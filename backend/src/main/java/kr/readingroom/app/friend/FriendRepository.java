package kr.readingroom.app.friend;

import java.time.Instant;
import java.util.UUID;
import org.jooq.DSLContext;
import org.jooq.Record;
import org.jooq.Result;
import org.springframework.stereotype.Repository;

/**
 * SQL 실행만 담당한다. 누가 무엇을 할 수 있는지는 FriendService에서 정한다.
 * 두 사람 사이 행은 하나(user_lo < user_hi). 친구 흐름은 app_user 행을 FOR UPDATE로 잠그지 않는다:
 * friendship·neighbor_recommendation을 넣을 때 외래 키 확인이 app_user에 거는 KEY SHARE와 부딪쳐 교착이 생기기 때문이다.
 */
@Repository
public class FriendRepository {
    private static final String PERSON = "u.public_id::text as public_id, u.nickname, u.avatar::text as avatar ";
    /** 관계 행에서 나(?)가 아닌 쪽 사용자 */
    private static final String OTHER = "join app_user u on u.id = case when f.user_lo = ? then f.user_hi else f.user_lo end and u.status = 'ACTIVE' ";
    private final DSLContext dsl;

    public FriendRepository(DSLContext dsl) {
        this.dsl = dsl;
    }

    public Record findUser(UUID publicId) {
        return dsl.fetchOne("select u.id, " + PERSON + "from app_user u where u.public_id = ?::uuid and u.status = 'ACTIVE'", publicId.toString());
    }

    /** 닉네임으로 찾는다(결정 #115): 지금 닉네임에 q가 들어간 사람, 정확히 같은 이름이 먼저. %·_는 글자 그대로.
     *  ponytail: ilike '%q%'는 사용자 전체를 훑는다. 사용자가 수만 명이 되면 pg_trgm 인덱스를 단다 */
    public Result<Record> searchByNickname(long userId, String q, int limit) {
        String like = "%" + q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_") + "%";
        return dsl.fetch("select u.id, " + PERSON + "from app_user u where u.status = 'ACTIVE' and u.nickname_chosen_at is not null and u.id <> ? "
                + "and u.nickname ilike ? escape '\\' order by (lower(u.nickname) = lower(?)) desc, length(u.nickname), u.id limit ?", userId, like, q, limit);
    }

    /** 6자리 친구 번호로 찾는다 (결정 #113) */
    public Record findUserByCode(String code) {
        return dsl.fetchOne("select u.id, " + PERSON + "from app_user u where u.friend_code = ? and u.status = 'ACTIVE'", code);
    }

    public String publicIdOf(long userId) {
        return dsl.fetchOne("select public_id::text as p from app_user where id = ?", userId).get("p", String.class);
    }

    /**
     * 같은 사람의 친구 요청을 이 트랜잭션 동안 한 줄로 세운다(보낸 대기 요청 수 한도가 동시 요청에도 새지 않게).
     * 권고 잠금 범위: 광장 7e9(PlazaRepository), 공유방 대화 8e9(RoomMessageRepository), 친구 요청 9e9.
     */
    public void lockRequester(long userId) {
        dsl.fetch("select pg_advisory_xact_lock(?)", 9_000_000_000L + userId);
    }

    public Record findPair(long lo, long hi) {
        return dsl.fetchOne("select id, requester, status, ended_at from friendship where user_lo = ? and user_hi = ?", lo, hi);
    }

    public Record lockPair(long lo, long hi) {
        return dsl.fetchOne("select id, requester, status, ended_at from friendship where user_lo = ? and user_hi = ? for update", lo, hi);
    }

    /** 새 대기 요청. 상대가 같은 순간 먼저 넣었으면 아무것도 넣지 않고 false */
    public boolean insertPending(long lo, long hi, long requester, Instant now) {
        return dsl.fetchOne("insert into friendship(user_lo, user_hi, requester, status, requested_at) values (?, ?, ?, 'PENDING', ?::timestamptz) "
                + "on conflict (user_lo, user_hi) do nothing returning id", lo, hi, requester, now.toString()) != null;
    }

    /** 끝난 관계를 새 요청으로 되살린다 */
    public void revive(long id, long requester, Instant now) {
        dsl.execute("update friendship set requester = ?, status = 'PENDING', requested_at = ?::timestamptz, accepted_at = null, ended_at = null where id = ?",
                requester, now.toString(), id);
    }

    public void accept(long id, Instant now) {
        dsl.execute("update friendship set status = 'ACCEPTED', accepted_at = ?::timestamptz where id = ?", now.toString(), id);
    }

    /** 거절·취소·삭제 */
    public void end(long id, Instant now) {
        dsl.execute("update friendship set status = 'ENDED', ended_at = ?::timestamptz where id = ?", now.toString(), id);
    }

    public int countPendingSent(long userId) {
        return dsl.fetchOne("select count(*) as n from friendship where requester = ? and status = 'PENDING'", userId).get("n", Integer.class);
    }

    /** 친구(수락됨)인지 */
    public boolean isFriend(long lo, long hi) {
        return dsl.fetchOne("select 1 from friendship where user_lo = ? and user_hi = ? and status = 'ACCEPTED'", lo, hi) != null;
    }

    /** 친구가 된 순(같으면 관계 행 순). 마을 집 순서다 */
    public Result<Record> friends(long userId) {
        return dsl.fetch("select " + PERSON + ", f.accepted_at from friendship f " + OTHER
                + "where (f.user_lo = ? or f.user_hi = ?) and f.status = 'ACCEPTED' order by f.accepted_at, f.id", userId, userId, userId);
    }

    /** sent=true면 내가 보낸, 아니면 내가 받은 대기 요청(오래된 순) */
    public Result<Record> pending(long userId, boolean sent) {
        return dsl.fetch("select " + PERSON + ", f.requested_at from friendship f " + OTHER
                + "where (f.user_lo = ? or f.user_hi = ?) and f.status = 'PENDING' and (f.requester = ?) = ? order by f.requested_at, f.id",
                userId, userId, userId, userId, sent);
    }
}
