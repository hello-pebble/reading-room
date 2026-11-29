package kr.readingroom.app.neighbor;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.List;
import java.util.Set;
import kr.readingroom.app.book.BookRepository;
import kr.readingroom.app.common.ApiException;
import kr.readingroom.app.common.Db;
import kr.readingroom.app.common.PublicId;
import kr.readingroom.app.common.RequestJson;
import kr.readingroom.app.friend.FriendRepository;
import kr.readingroom.app.neighbor.dto.HouseResponse;
import kr.readingroom.app.neighbor.dto.LetterResponse;
import kr.readingroom.app.neighbor.dto.RecommendRequest;
import kr.readingroom.app.neighbor.dto.RecommendationResponse;
import kr.readingroom.app.neighbor.dto.RecommendedBook;
import kr.readingroom.app.neighbor.dto.ShelveResponse;
import kr.readingroom.app.room.RoomArchiveRepository;
import org.jooq.Record;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

/**
 * 이웃집 책 추천 (결정 #49·#62): 읽는 중이거나 완독한 내 책 한 권을 이웃집 책장 아래 칸에 꽂아 둔다. 보낸 사람은 닉네임으로 밝힌다.
 * 집마다 확인 전 추천은 한 권(DB 부분 유니크 인덱스로 동시 요청에도 보장), 집 주인만 확인하며, 내 책과 기록은 바꾸지 않는다.
 * 방문·추천은 친구에게만 된다(결정 #107, 403 FRIEND_REQUIRED). 친구를 지워도 이미 받은 추천(/me/…)은 그대로다.
 */
@Service
public class NeighborService {
    /** 추천할 수 있는 책 상태: 지금 읽는 책, 완독한 책. 포기·나중에 읽을 책은 제외한다 */
    private static final Set<String> ELIGIBLE = Set.of("READING", "DONE");
    /** 책갈피 편지 길이(광장 대화와 같다, 결정 #108) */
    static final int LETTER_MAX = 300;
    private final NeighborRepository neighbors;
    private final FriendRepository friends;
    private final RoomArchiveRepository archives;
    private final BookRepository books;
    private final Clock clock;

    public NeighborService(NeighborRepository neighbors, FriendRepository friends, RoomArchiveRepository archives, BookRepository books, Clock clock) {
        this.neighbors = neighbors;
        this.friends = friends;
        this.archives = archives;
        this.books = books;
        this.clock = clock;
    }

    /** 이웃집 방문: 아래 칸이 비어 있는지, 내가 꽂은 책이 있는지 */
    public HouseResponse visit(long userId, String publicId) {
        Record house = house(userId, publicId, false);
        Record open = neighbors.findOpen(house.get("id", Long.class));
        boolean mine = open != null && open.get("from_user", Long.class) == userId;
        return new HouseResponse(house.get("public_id", String.class), house.get("nickname", String.class), open != null, mine, mine ? book(open) : null);
    }

    /** 내 책 한 권을 그 집에 꽂는다. 자격은 꽂는 순간의 책 상태로 다시 검사한다. */
    @Transactional
    public RecommendationResponse recommend(long userId, String publicId, RecommendRequest body) {
        long bookId = bookId(body.bookId());
        Record house = house(userId, publicId, true);
        Record book = neighbors.findOwnedBook(bookId, userId);
        if (book == null) throw new ApiException(HttpStatus.NOT_FOUND, "BOOK_NOT_FOUND", "내 책을 찾을 수 없어요");
        if (!ELIGIBLE.contains(book.get("status", String.class)))
            throw new ApiException(HttpStatus.BAD_REQUEST, "BOOK_NOT_ELIGIBLE", "읽는 중이거나 다 읽은 책만 추천할 수 있어요");
        Integer total = book.get("total_pages", Integer.class);
        String letter = letter(body.letter());
        Integer letterPage = letterPage(body.letterPage(), total);
        if ((letter == null) != (letterPage == null))
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_LETTER", "편지와 열릴 쪽수를 함께 적어 주세요");
        Long saved = neighbors.insert(house.get("id", Long.class), userId, book.get("isbn", String.class), book.get("title", String.class),
                book.get("author", String.class), book.get("cover_url", String.class), total, letter, letterPage, clock.instant());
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

    /**
     * [나중에 읽을 책에 담기] (결정 #108): 받은 추천을 내 책에 잇고 확인까지 한 번에 한다(칸이 빈다).
     * 같은 ISBN의 읽는 중·완독 책이 있으면 그 책, 포기한 책뿐이면 같은 ISBN의 나중에 읽을 책, 없으면 나중에 읽을 책을 새로 만든다.
     * 친구 여부는 보지 않는다(받은 추천은 친구를 지워도 남는다, #107).
     */
    @Transactional
    public ShelveResponse shelve(long userId) {
        Record rec = neighbors.lockOpen(userId);
        if (rec == null) throw new ApiException(HttpStatus.NOT_FOUND, "NO_RECOMMENDATION", "확인할 추천이 없어요");
        String isbn = rec.get("isbn", String.class);
        Long target = null;
        if (isbn != null && !isbn.isBlank()) {
            Record mine = archives.myBookByIsbn(userId, isbn);
            if (mine != null && !"DROPPED".equals(mine.get("status", String.class))) target = mine.get("id", Long.class);
            else if (mine != null) {           // 포기한 책에 묶이면 다시 읽어도 열리지 않는다
                Record later = books.findLaterByIsbn(userId, isbn);
                if (later != null) target = later.get("id", Long.class);
            }
        }
        boolean created = target == null;
        if (created)
            target = archives.insertLaterBook(userId, isbn, rec.get("title", String.class), rec.get("author", String.class),
                    rec.get("cover_url", String.class), rec.get("letter_total_pages", Integer.class)).get("id", Long.class);
        neighbors.shelve(rec.get("id", Long.class), target, clock.instant());
        return new ShelveResponse(target, created);
    }

    /** 내 책에 이어진 편지들. 쪽수에 도착한 편지는 여기서 처음 열린 것으로 기록하고(한 번 열리면 계속 열림), 열린 것만 내용을 준다 */
    @Transactional
    public List<LetterResponse> letters(long userId) {
        neighbors.openReached(userId, clock.instant());
        List<LetterResponse> out = new ArrayList<>();
        for (Record r : neighbors.letters(userId)) {
            boolean opened = r.get("letter_opened_at") != null;
            out.add(new LetterResponse(r.get("id", Long.class), r.get("book_id", Long.class), r.get("from_nickname", String.class),
                    r.get("page", Integer.class), r.get("letter_page", Integer.class), opened, r.get("letter_read_at") != null,
                    opened ? r.get("letter", String.class) : null));
        }
        return out;
    }

    /** 열린 내 편지를 읽음으로(노란 별 끄기). 남의 편지·잠긴 편지는 구별 없이 404 */
    @Transactional
    public void readLetter(long userId, long id) {
        if (neighbors.markRead(id, userId, clock.instant()) == 0)
            throw new ApiException(HttpStatus.NOT_FOUND, "LETTER_NOT_FOUND", "열린 편지를 찾을 수 없어요");
    }

    /** 편지: 없으면 null. 앞뒤 공백을 뺀 1~300자(코드 포인트, DB와 같은 셈) */
    private static String letter(JsonNode v) {
        if (!RequestJson.present(v)) return null;
        String s = v.isTextual() ? v.asText().strip() : null;
        if (s == null || s.isEmpty() || s.codePointCount(0, s.length()) > LETTER_MAX)
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_LETTER", "편지는 1~300자로 적어 주세요");
        return s;
    }

    /** 열릴 쪽수: 없으면 null. 1~보낸 책 전체 쪽수(없으면 9999) */
    private static Integer letterPage(JsonNode v, Integer total) {
        if (!RequestJson.present(v)) return null;
        int max = total == null ? 9999 : total;
        if (!v.isIntegralNumber() || v.asLong() < 1 || v.asLong() > max)
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_LETTER_PAGE", "열릴 쪽수는 1~" + max + "쪽으로 적어 주세요");
        return v.asInt();
    }

    /**
     * 번호 모양이 아니거나 없는 집은 404, 내 집은 400, 친구가 아니면 403.
     * lock이면(추천) 친구 행을 FOR SHARE로 잡아 이 트랜잭션이 끝날 때까지 친구 삭제가 기다린다. 삭제가 먼저 끝났으면 친구가 아니다.
     */
    private Record house(long userId, String publicId, boolean lock) {
        java.util.UUID id = PublicId.parse(publicId);
        Record house = id == null ? null : neighbors.findHouse(id);
        if (house == null) throw new ApiException(HttpStatus.NOT_FOUND, "HOUSE_NOT_FOUND", "이웃집을 찾을 수 없어요");
        long owner = house.get("id", Long.class);
        if (owner == userId) throw new ApiException(HttpStatus.BAD_REQUEST, "OWN_HOUSE", "내 집에는 추천할 수 없어요");
        long lo = Math.min(userId, owner), hi = Math.max(userId, owner);
        if (!(lock ? friends.lockFriend(lo, hi) : friends.isFriend(lo, hi)))
            throw new ApiException(HttpStatus.FORBIDDEN, "FRIEND_REQUIRED", "친구의 집에만 들어갈 수 있어요");
        return house;
    }

    private static long bookId(JsonNode v) {
        if (!RequestJson.present(v) || !v.isIntegralNumber() || !v.canConvertToLong() || v.asLong() <= 0)
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_BOOK_ID", "bookId가 올바르지 않아요");
        return v.asLong();
    }

    private static RecommendedBook book(Record r) {
        return new RecommendedBook(r.get("isbn", String.class), r.get("title", String.class), r.get("author", String.class), r.get("cover_url", String.class));
    }

    private static RecommendationResponse view(Record r) {
        Instant at = Db.instant(r, "created_at");
        return new RecommendationResponse(r.get("id", Long.class), r.get("from_nickname", String.class), book(r), at, r.get("letter_page", Integer.class));
    }
}
