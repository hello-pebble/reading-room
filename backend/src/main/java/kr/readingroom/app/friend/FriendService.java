package kr.readingroom.app.friend;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Map;
import java.util.UUID;
import kr.readingroom.app.common.ApiException;
import kr.readingroom.app.common.Db;
import kr.readingroom.app.common.IpWindowLimit;
import kr.readingroom.app.common.PublicId;
import kr.readingroom.app.friend.dto.FriendRequestView;
import kr.readingroom.app.friend.dto.FriendResponse;
import kr.readingroom.app.friend.dto.FriendsResponse;
import kr.readingroom.app.friend.dto.PersonResponse;
import kr.readingroom.app.saju.SajuService;
import kr.readingroom.app.saju.dto.SajuResponse;
import org.jooq.Record;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 친구 요청 → 상대 수락 → 친구 (결정 #107). 두 사람 사이 관계 행은 하나이고 사람은 공개 번호로만 가리킨다.
 * 거절·취소·삭제 뒤 24시간은 두 사람 누구도 다시 요청할 수 없다. 요청 만들기는 사용자당 분당 5번·하루 30번, 보낸 대기 요청은 50개까지.
 */
@Service
public class FriendService {
    static final Duration COOLDOWN = Duration.ofHours(24);
    static final int MAX_PENDING_SENT = 50;
    private final FriendRepository friends;
    private final Clock clock;
    private final ObjectMapper json;
    private final SajuService saju;
    // 메모리에만 센다(다른 횟수 제한과 같다). 키는 요청자 공개 번호
    private final IpWindowLimit perMinute, perDay;

    public FriendService(FriendRepository friends, Clock clock, ObjectMapper json, SajuService saju) {
        this.friends = friends;
        this.clock = clock;
        this.json = json;
        this.saju = saju;
        this.perMinute = new IpWindowLimit(clock, 5, Duration.ofMinutes(1));
        this.perDay = new IpWindowLimit(clock, 30, Duration.ofDays(1));
    }

    public FriendsResponse list(long userId) {
        var rows = friends.friends(userId);
        Map<String, SajuResponse> results = saju.byPublicIds(rows.map(r -> r.get("public_id", String.class)));
        List<FriendResponse> fs = rows.map(r -> friend(r, Db.instant(r, "accepted_at"), results));
        return new FriendsResponse(fs, pending(userId, false), pending(userId, true));
    }

    /** 친구 번호(code, 6자리) 또는 공개 번호(publicId)로 찾는다 */
    public PersonResponse lookup(long userId, String publicId, String code) {
        Record other = code != null ? byCode(userId, code) : other(userId, publicId);
        long o = other.get("id", Long.class);
        Record pair = friends.findPair(Math.min(userId, o), Math.max(userId, o));
        return person(other, relation(pair, userId), sajuOf(other));
    }

    /** 닉네임으로 찾기(결정 #115). 관계는 공개 번호로 이어져 있어 닉네임을 바꿔도 같은 사람이다 */
    public List<PersonResponse> search(long userId, String nickname) {
        String q = nickname == null ? "" : nickname.trim();
        if (q.isEmpty() || q.length() > 20) throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_NICKNAME", "찾을 닉네임을 1~20자로 적어 주세요");
        var rows = friends.searchByNickname(userId, q, 10);
        Map<String, SajuResponse> results = saju.byPublicIds(rows.map(u -> u.get("public_id", String.class)));
        return rows.map(u -> {
            long o = u.get("id", Long.class);
            return person(u, relation(friends.findPair(Math.min(userId, o), Math.max(userId, o)), userId), results.get(u.get("public_id", String.class)));
        });
    }

    /** 이미 보낸 대기 요청이면 created=false(같은 답, 새 행 없음) */
    public record Sent(PersonResponse person, boolean created) {}

    @Transactional
    public Sent request(long userId, String publicId) {
        Record other = other(userId, publicId);
        long o = other.get("id", Long.class), lo = Math.min(userId, o), hi = Math.max(userId, o);
        Instant now = clock.instant();
        friends.lockRequester(userId);
        Record pair = friends.lockPair(lo, hi);
        if (pair != null) {
            String rel = relation(pair, userId);
            if (rel.equals("SENT")) return new Sent(person(other, rel, sajuOf(other)), false);
            if (rel.equals("FRIEND")) throw new ApiException(HttpStatus.CONFLICT, "ALREADY_FRIENDS", "이미 친구예요");
            if (rel.equals("RECEIVED"))
                throw new ApiException(HttpStatus.CONFLICT, "REQUEST_RECEIVED", "상대가 먼저 친구 요청을 보냈어요. 받은 요청에서 수락해 주세요");
            Instant ended = Db.instant(pair, "ended_at");
            if (ended.plus(COOLDOWN).isAfter(now))
                throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "FRIEND_COOLDOWN", "지금은 친구 요청을 보낼 수 없어요. 내일 다시 시도해 주세요");
        }
        if (friends.countPendingSent(userId) >= MAX_PENDING_SENT)
            throw new ApiException(HttpStatus.CONFLICT, "TOO_MANY_PENDING", "보낸 요청이 너무 많아요. 보낸 요청을 정리한 뒤 다시 보내 주세요");
        String key = friends.publicIdOf(userId);
        if (!perMinute.tryAcquire(key) || !perDay.tryAcquire(key))
            throw new ApiException(HttpStatus.TOO_MANY_REQUESTS, "TOO_MANY_FRIEND_REQUESTS", "친구 요청을 너무 자주 보냈어요. 조금 뒤에 다시 보내 주세요");
        if (pair != null) friends.revive(pair.get("id", Long.class), userId, now);
        else if (!friends.insertPending(lo, hi, userId, now)) {
            // 상대가 같은 순간 먼저 요청했다: 자동 수락하지 않는다
            Record raced = friends.lockPair(lo, hi);
            throw "RECEIVED".equals(relation(raced, userId))
                    ? new ApiException(HttpStatus.CONFLICT, "REQUEST_RECEIVED", "상대가 먼저 친구 요청을 보냈어요. 받은 요청에서 수락해 주세요")
                    : new ApiException(HttpStatus.CONFLICT, "REQUEST_CHANGED", "요청 상태가 바뀌었어요. 다시 확인해 주세요");
        }
        return new Sent(person(other, "SENT", sajuOf(other)), true);
    }

    /** 그 사람이 나에게 보낸 대기 요청을 수락한다 */
    @Transactional
    public FriendResponse accept(long userId, String publicId) {
        Record other = other(userId, publicId);
        Record pair = receivedPending(userId, other);
        Instant now = clock.instant();
        friends.accept(pair.get("id", Long.class), now);
        return friend(other, now, saju.byPublicIds(List.of(other.get("public_id", String.class))));
    }

    @Transactional
    public void reject(long userId, String publicId) {
        Record pair = receivedPending(userId, other(userId, publicId));
        friends.end(pair.get("id", Long.class), clock.instant());
    }

    /** 내가 보낸 대기 요청 취소 */
    @Transactional
    public void cancel(long userId, String publicId) {
        Record pair = lockedPair(userId, other(userId, publicId));
        if (pair == null || !"SENT".equals(relation(pair, userId))) throw notFoundRequest();
        friends.end(pair.get("id", Long.class), clock.instant());
    }

    /** 친구 삭제: 어느 쪽이든. 이미 받은 추천은 그대로 둔다 */
    @Transactional
    public void delete(long userId, String publicId) {
        Record pair = lockedPair(userId, other(userId, publicId));
        if (pair == null || !"ACCEPTED".equals(pair.get("status", String.class)))
            throw new ApiException(HttpStatus.NOT_FOUND, "FRIEND_NOT_FOUND", "친구 목록에 없는 사람이에요");
        friends.end(pair.get("id", Long.class), clock.instant());
    }

    private Record receivedPending(long userId, Record other) {
        Record pair = lockedPair(userId, other);
        if (pair == null || !"RECEIVED".equals(relation(pair, userId))) throw notFoundRequest();
        return pair;
    }

    private Record lockedPair(long userId, Record other) {
        long o = other.get("id", Long.class);
        return friends.lockPair(Math.min(userId, o), Math.max(userId, o));
    }

    private static ApiException notFoundRequest() {
        return new ApiException(HttpStatus.NOT_FOUND, "REQUEST_NOT_FOUND", "이미 처리된 요청이에요. 목록을 새로 확인해 주세요");
    }

    private static String relation(Record pair, long userId) {
        if (pair == null) return "NONE";
        return switch (pair.get("status", String.class)) {
            case "ACCEPTED" -> "FRIEND";
            case "PENDING" -> pair.get("requester", Long.class) == userId ? "SENT" : "RECEIVED";
            default -> "NONE";
        };
    }

    /** 상대(공개 번호): 모양이 틀리거나 없으면 404, 나 자신이면 400 */
    private Record byCode(long userId, String code) {
        String c = code.trim().toUpperCase();
        Record u = c.matches("[A-Z0-9]{6}") ? friends.findUserByCode(c) : null;
        return mine(userId, u);
    }

    private Record other(long userId, String publicId) {
        UUID id = PublicId.parse(publicId);
        Record u = id == null ? null : friends.findUser(id);
        return mine(userId, u);
    }

    private static Record mine(long userId, Record u) {
        if (u == null) throw new ApiException(HttpStatus.NOT_FOUND, "USER_NOT_FOUND", "그 번호의 사람을 찾을 수 없어요. 친구 번호를 다시 확인해 주세요");
        if (u.get("id", Long.class) == userId) throw new ApiException(HttpStatus.BAD_REQUEST, "SELF_FRIEND", "내 번호예요. 친구의 번호를 넣어 주세요");
        return u;
    }

    private List<FriendRequestView> pending(long userId, boolean sent) {
        return friends.pending(userId, sent).map(r -> new FriendRequestView(r.get("public_id", String.class), r.get("nickname", String.class),
                avatar(r), Db.instant(r, "requested_at")));
    }

    private PersonResponse person(Record u, String relation, SajuResponse result) {
        return new PersonResponse(u.get("public_id", String.class), u.get("nickname", String.class), avatar(u), relation, result);
    }

    private FriendResponse friend(Record u, Instant since, Map<String, SajuResponse> results) {
        String id = u.get("public_id", String.class);
        return new FriendResponse(id, u.get("nickname", String.class), avatar(u), since, results.get(id));
    }

    private SajuResponse sajuOf(Record u) {
        String id = u.get("public_id", String.class);
        return saju.byPublicIds(List.of(id)).get(id);
    }

    private JsonNode avatar(Record r) {
        try {
            return json.readTree(r.get("avatar", String.class));
        } catch (Exception e) {
            return null;
        }
    }
}
