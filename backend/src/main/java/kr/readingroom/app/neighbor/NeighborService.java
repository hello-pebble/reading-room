package kr.readingroom.app.neighbor;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Clock;
import java.time.Instant;
import java.util.Set;
import kr.readingroom.app.common.ApiException;
import kr.readingroom.app.common.Db;
import kr.readingroom.app.common.PublicId;
import kr.readingroom.app.common.RequestJson;
import kr.readingroom.app.friend.FriendRepository;
import kr.readingroom.app.neighbor.dto.HouseResponse;
import kr.readingroom.app.neighbor.dto.NeighborPerson;
import kr.readingroom.app.neighbor.dto.ShelfBook;
import kr.readingroom.app.neighbor.dto.RecommendRequest;
import kr.readingroom.app.neighbor.dto.RecommendationResponse;
import kr.readingroom.app.neighbor.dto.RecommendedBook;
import org.jooq.Record;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 이웃집 책 추천 (결정 #49·#62): 읽는 중이거나 완독한 내 책 한 권을 이웃집 책장 아래 칸에 꽂아 둔다. 보낸 사람은 닉네임으로 밝힌다.
 * 집마다 확인 전 추천은 한 권(DB 부분 유니크 인덱스로 동시 요청에도 보장), 집 주인만 확인하며, 내 책과 기록은 바꾸지 않는다.
 * 방문과 추천은 누구나 된다(결정 #113·#114). 집에는 친구인지(friend)만 알려 준다. 집마다 확인 전 추천은 한 권이다.
 */
@Service
public class NeighborService {
    /** 추천할 수 있는 책 상태: 지금 읽는 책, 완독한 책. 포기·나중에 읽을 책은 제외한다 */
    private static final Set<String> ELIGIBLE = Set.of("READING", "DONE");
    /** 이웃집 책장에 보이는 읽은 책 수: 내 책장의 최근 28권과 같다(결정 #36) */
    static final int SHELF = 28;
    private final NeighborRepository neighbors;
    private final FriendRepository friends;
    private final Clock clock;

    public NeighborService(NeighborRepository neighbors, FriendRepository friends, Clock clock) {
        this.neighbors = neighbors;
        this.friends = friends;
        this.clock = clock;
    }

    /** 이웃집 방문: 아래 칸이 비어 있는지, 내가 꽂은 책이 있는지, 친구인지 */
    public HouseResponse visit(long userId, String publicId) {
        Record house = find(userId, publicId);
        long owner = house.get("id", Long.class);
        Record open = neighbors.findOpen(owner);
        boolean mine = open != null && open.get("from_user", Long.class) == userId;
        java.util.List<ShelfBook> shelf = neighbors.finishedBooks(owner, SHELF).map(b -> new ShelfBook(b.get("title", String.class), b.get("author", String.class),
                b.get("cover_url", String.class), b.get("isbn", String.class), Db.instant(b, "finished_at")));
        return new HouseResponse(house.get("public_id", String.class), house.get("nickname", String.class), open != null, mine, mine ? book(open) : null,
                friends.isFriend(Math.min(userId, owner), Math.max(userId, owner)), shelf);
    }

    /** 친구가 적을 때 남는 집 채우기(결정 #113): 마을에 들어올 때마다 새로 섞는다. 집은 8채라 많아야 8명 */
    public java.util.List<NeighborPerson> random(long userId, int limit) {
        return neighbors.random(userId, Math.max(0, Math.min(8, limit))).map(r -> new NeighborPerson(r.get("public_id", String.class), r.get("nickname", String.class), avatar(r)));
    }

    private final com.fasterxml.jackson.databind.ObjectMapper json = new com.fasterxml.jackson.databind.ObjectMapper();

    private JsonNode avatar(Record r) {
        try {
            return json.readTree(r.get("avatar", String.class));
        } catch (Exception e) {
            return null;
        }
    }

    /** 내 책 한 권을 그 집에 꽂는다. 자격은 꽂는 순간의 책 상태로 다시 검사한다. */
    @Transactional
    public RecommendationResponse recommend(long userId, String publicId, RecommendRequest body) {
        long bookId = bookId(body.bookId());
        String message = body.message() == null || body.message().isEmpty() ? null : body.message();
        if (message != null && message.length() > 2000) throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_MESSAGE", "문구는 2000자까지예요");
        Record house = find(userId, publicId);
        Record book = neighbors.findOwnedBook(bookId, userId);
        if (book == null) throw new ApiException(HttpStatus.NOT_FOUND, "BOOK_NOT_FOUND", "내 책을 찾을 수 없어요");
        if (!ELIGIBLE.contains(book.get("status", String.class)))
            throw new ApiException(HttpStatus.BAD_REQUEST, "BOOK_NOT_ELIGIBLE", "읽는 중이거나 다 읽은 책만 추천할 수 있어요");
        Long saved = neighbors.insert(house.get("id", Long.class), userId, book.get("isbn", String.class), book.get("title", String.class),
                book.get("author", String.class), book.get("cover_url", String.class), message, clock.instant());
        if (saved == null) throw new ApiException(HttpStatus.CONFLICT, "HOUSE_OCCUPIED", "아직 집 주인이 책을 확인하지 않았어요");
        return view(neighbors.findOpen(house.get("id", Long.class)));
    }

    /** 내 집에 도착한 확인 전 추천. 없으면 null (컨트롤러가 204로 답한다) */
    public RecommendationResponse mine(long userId) {
        Record open = neighbors.findOpen(userId);
        return open == null ? null : view(open);
    }

    /** 집 주인이 [확인했어요]: 칸이 비어 다시 추천받을 수 있다. 확인만으로 내 책장에 책을 더하지 않는다. */
    @Transactional
    public void confirm(long userId) {
        if (neighbors.confirm(userId, clock.instant()) == 0)
            throw new ApiException(HttpStatus.NOT_FOUND, "NO_RECOMMENDATION", "확인할 추천이 없어요");
    }

    /** 번호 모양이 아니거나 없는 집은 404, 내 집은 400 */
    private Record find(long userId, String publicId) {
        java.util.UUID id = PublicId.parse(publicId);
        Record house = id == null ? null : neighbors.findHouse(id);
        if (house == null) throw new ApiException(HttpStatus.NOT_FOUND, "HOUSE_NOT_FOUND", "이웃집을 찾을 수 없어요");
        if (house.get("id", Long.class) == userId) throw new ApiException(HttpStatus.BAD_REQUEST, "OWN_HOUSE", "내 집에는 추천할 수 없어요");
        return house;
    }

    private static long bookId(JsonNode v) {
        if (!RequestJson.present(v) || !v.isIntegralNumber() || !v.canConvertToLong() || v.asLong() <= 0)
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_BOOK_ID", "bookId가 올바르지 않아요");
        return v.asLong();
    }

    private static RecommendedBook book(Record r) {
        return new RecommendedBook(r.get("isbn", String.class), r.get("title", String.class), r.get("author", String.class), r.get("cover_url", String.class), r.get("message", String.class));
    }

    private static RecommendationResponse view(Record r) {
        Instant at = Db.instant(r, "created_at");
        return new RecommendationResponse(r.get("id", Long.class), r.get("from_nickname", String.class), book(r), at);
    }
}
