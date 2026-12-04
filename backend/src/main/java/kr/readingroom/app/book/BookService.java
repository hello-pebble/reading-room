package kr.readingroom.app.book;

import kr.readingroom.app.book.dto.*;
import com.fasterxml.jackson.databind.JsonNode;
import kr.readingroom.app.common.RequestJson;
import java.time.Clock;
import java.util.ArrayList;
import java.util.List;
import kr.readingroom.app.common.ApiException;
import kr.readingroom.app.common.Db;
import org.jooq.Record;
import org.springframework.dao.DuplicateKeyException;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;

@Service
public class BookService {
    public static final int MAX_PAGES = 9999;
    private final BookRepository bookRepository;
    private final Clock clock;

    public BookService(BookRepository bookRepository, Clock clock) {
        this.bookRepository = bookRepository;
        this.clock = clock;
    }

    /** 전체 쪽수: 비우거나 1~9999. 0·음수는 비운 것으로 보고 9999를 넘으면 9999로 맞춘다 (프로토타입과 같다). */
    public static Integer normTotal(JsonNode n) {
        if (n == null || n.isNull() || !n.isNumber()) return null;
        long v = Math.round(n.asDouble());
        return v < 1 ? null : (int) Math.min(MAX_PAGES, v);
    }

    private static ApiException pagesRequired() {
        return new ApiException(HttpStatus.BAD_REQUEST, "PAGES_REQUIRED", "전체 쪽수를 먼저 입력해 주세요 (1~" + MAX_PAGES + "쪽)");
    }

    public static int percent(int current, Integer total) {
        return Math.min(100, Math.max(0, (int) Math.round(current * 100.0 / total)));
    }

    public BookResponse create(long userId, CreateBookRequest b) {
        String title = b.title();
        if (title == null || title.isBlank() || title.length() > 200)
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_TITLE", "제목은 1~200자로 적어 주세요");
        String author = b.author() == null || b.author().isEmpty() ? null : b.author();
        if (author != null && author.length() > 200) throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_AUTHOR", "저자는 200자까지 적어 주세요");
        String cover = b.coverUrl() == null || b.coverUrl().isEmpty() ? null : b.coverUrl();
        if (cover != null && (cover.length() > 1000 || !cover.matches("(?i)https?://\\S+")))   // 다른 사람 화면에도 그려지는 그림이라 웹 주소만
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_COVER", "표지는 http(s) 주소만 쓸 수 있어요");
        String isbn = b.isbn() == null ? "" : b.isbn().replaceAll("[\\s-]", "");
        if (!isbn.isEmpty() && !isbn.matches("\\d{9}[\\dXx]|\\d{13}"))
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_ISBN", "ISBN은 10자리나 13자리 숫자예요");
        isbn = isbn.isEmpty() ? null : isbn.toUpperCase();
        Integer total = normTotal(b.totalPages());
        int cur = RequestJson.present(b.currentPage()) && b.currentPage().isNumber() ? (int) Math.max(0, Math.min(MAX_PAGES, Math.round(b.currentPage().asDouble()))) : 0;
        boolean toLater = "LATER".equals(b.status());
        if (b.status() != null && !toLater && !"READING".equals(b.status()))
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_STATUS", "status는 READING 또는 LATER예요");
        if (!toLater && total == null) throw pagesRequired();   // 소파에 올릴 때는 전체 쪽수가 꼭 있어야 한다 (결정 #134). 나중에 읽을 책은 없어도 된다
        try {
            Record later = isbn == null ? null : bookRepository.findLaterByIsbn(userId, isbn);
            if (later != null && toLater) return view(owned(userId, later.get("id", Long.class)));   // 이미 담긴 책은 다시 만들지 않는다
            if (toLater)             // 나중에 읽을 책에 담기(공유방 스포 안내 등): 소파와 상관없다
                return view(bookRepository.insert(userId, isbn, title.trim(), author, cover, total, 0, "LATER", clock.instant().toString()));
            if (later != null)       // 공유방에서 가져와 "나중에 읽을 책"에 담긴 책이면 새로 만들지 않고 읽는 중으로 바꾼다(공유방 기록이 따라온다)
                return view(bookRepository.promoteLater(later.get("id", Long.class), total, cur, clock.instant().toString()));
            Record r = bookRepository.insert(userId, isbn, title.trim(), author, cover, total, cur, "READING", clock.instant().toString());
            return view(r);
        } catch (DuplicateKeyException e) {
            throw new ApiException(HttpStatus.CONFLICT, "ALREADY_READING", "소파에 이미 읽는 책이 있어요. 먼저 완독하거나 하차해 주세요");
        }
    }

    /** 나중에 읽을 책을 소파에 올린다(LATER → READING). 공유방 기록은 같은 책이라 따라온다 */
    public BookResponse start(long userId, long id, JsonNode totalPages) {
        Record cur = owned(userId, id);
        if (!"LATER".equals(cur.get("status", String.class)))
            throw new ApiException(HttpStatus.CONFLICT, "NOT_LATER", "나중에 읽을 책만 소파에 올릴 수 있어요");
        Integer total = totalPages == null ? null : normTotal(totalPages);   // 요청으로 받은 전체 쪽수가 있으면 그 값, 없으면 담아 둔 값
        if (total == null && cur.get("total_pages", Integer.class) == null) throw pagesRequired();   // 결정 #134
        try {
            return view(bookRepository.promoteLater(id, total, 0, clock.instant().toString()));
        } catch (DuplicateKeyException e) {
            throw new ApiException(HttpStatus.CONFLICT, "ALREADY_READING", "소파에 이미 읽는 책이 있어요. 먼저 완독하거나 하차해 주세요");
        }
    }

    public BookResponse patch(long userId, long id, PatchBookRequest b) {
        Record cur = owned(userId, id);
        Integer total = cur.get("total_pages", Integer.class);
        if ((b.totalPages() != null)) total = normTotal(b.totalPages());
        int page = cur.get("current_page", Integer.class);
        if (RequestJson.present(b.currentPage())) {
            if (!b.currentPage().isNumber()) throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_PAGE", "쪽수는 숫자예요");
            long want = Math.min(MAX_PAGES, Math.round(b.currentPage().asDouble()));   // 메모의 쪽과 같이 반올림
            if (want >= 0) page = (int) (total == null ? want : Math.min(want, total));   // 전체 쪽수까지로 자른다(결정 #133). 전체 쪽수만 줄일 때는 읽은 쪽을 건드리지 않는다.
            // 소파의 현재 쪽 칸에 직접 쓴 값이라 오타 정정으로 줄일 수 있고 음수는 무시한다(결정 #132). 자동으로 올리는 raisePage만 줄지 않는다
        }
        Record r = bookRepository.updateProgress(total, page, id);
        return view(r);
    }

    /**
     * 현재 쪽을 올린다. 줄이지 않고, 전체 쪽수가 있으면 그 이상으로는 올리지 않는다.
     * (메모·스탠드 끄기·직접 기록·완독이 같은 규칙을 쓴다)
     */
    public void raisePage(long bookId, int page) {
        bookRepository.raisePage(Math.max(0, Math.min(MAX_PAGES, page)), MAX_PAGES, bookId);
    }

    public List<BookResponse> list(long userId, String status) {
        if (status != null && !List.of("READING", "DONE", "DROPPED", "LATER").contains(status))
            throw new ApiException(HttpStatus.BAD_REQUEST, "BAD_STATUS", "status는 READING/DONE/DROPPED/LATER 중 하나예요");
        List<BookResponse> out = new ArrayList<>();
        var rs = status == null
                ? bookRepository.findAll(userId)
                : bookRepository.findByStatus(userId, status);
        rs.forEach(r -> out.add(view(r)));
        return out;
    }

    public BookResponse get(long userId, long id) {
        return view(owned(userId, id));
    }

    /** 남의 책이나 없는 책은 404. */
    public Record owned(long userId, long id) {
        Record r = bookRepository.findOwned(id, userId);
        if (r == null) throw new ApiException(HttpStatus.NOT_FOUND, "NOT_FOUND", "책을 찾을 수 없어요");
        return r;
    }

    public BookResponse view(Record r) {
        Integer total = r.get("total_pages", Integer.class);
        int page = r.get("current_page", Integer.class);
        Record t = bookRepository.readTotals(r.get("id", Long.class)); // ponytail: 책마다 한 번 더 묻는다. 책장이 수백 권이 되면 목록 쿼리에 합쳐 넣는다
        return new BookResponse(r.get("id", Long.class), r.get("isbn", String.class), r.get("title", String.class),
                r.get("author", String.class), r.get("cover_url", String.class), total, page, total == null ? null : percent(page, total),
                r.get("status", String.class), r.get("rating", Short.class), r.get("one_line_review", String.class),
                Db.instant(r, "started_at"), Db.instant(r, "finished_at"), t.get("minutes", Integer.class), t.get("n", Integer.class));
    }

}
