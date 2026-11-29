package kr.readingroom.app.neighbor;

import java.time.Instant;
import org.jooq.DSLContext;
import org.jooq.Record;
import org.jooq.Result;
import org.springframework.stereotype.Repository;

/** SQL 실행만 담당한다. 책 자격·집 주인 확인 같은 규칙은 NeighborService에서 한다. */
@Repository
public class NeighborRepository {
    private static final String COLS = "r.id, r.to_user, r.from_user, u.nickname as from_nickname, r.isbn, r.title, r.author, r.cover_url, r.created_at, r.confirmed_at, r.letter_page ";
    /**
     * 책갈피 편지가 열리는 쪽(결정 #108). 두 책의 전체 쪽수가 다 있고 다르면 비율로 환산해 올림하고 [1, 받은 책 쪽수]로 자른다.
     * 세 값이 정수라 ceil(a*b/c) 대신 (a*b + c - 1) / c로 올림한다.
     */
    private static final String EFF_PAGE = "(case when b.total_pages is not null and r.letter_total_pages is not null and b.total_pages <> r.letter_total_pages "
            + "then least(b.total_pages, greatest(1, (r.letter_page * b.total_pages + r.letter_total_pages - 1) / r.letter_total_pages)) else r.letter_page end)";
    private final DSLContext dsl;

    public NeighborRepository(DSLContext dsl) {
        this.dsl = dsl;
    }

    /** 공개 번호(UUID)로 집 주인을 찾는다 (결정 #69) */
    public Record findHouse(java.util.UUID publicId) {
        return dsl.fetchOne("select id, public_id::text as public_id, nickname from app_user where public_id = ?::uuid and status = 'ACTIVE'", publicId.toString());
    }

    /** 내 책(소유 확인)의 추천에 복사할 정보와 상태 */
    public Record findOwnedBook(long bookId, long userId) {
        return dsl.fetchOne("select isbn, title, author, cover_url, total_pages, status from book where id = ? and user_id = ?", bookId, userId);
    }

    /** 집마다 미확인 추천은 한 권(부분 유니크 인덱스). 이미 차 있으면 아무것도 넣지 않고 null. 넣었으면 id */
    public Long insert(long toUser, long fromUser, String isbn, String title, String author, String coverUrl, Integer totalPages,
                       String letter, Integer letterPage, Instant now) {
        Record r = dsl.fetchOne("insert into neighbor_recommendation(to_user, from_user, isbn, title, author, cover_url, letter_total_pages, letter, letter_page, created_at) "
                + "values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?::timestamptz) on conflict (to_user) where confirmed_at is null do nothing returning id",
                toUser, fromUser, isbn, title, author, coverUrl, totalPages, letter, letterPage, now.toString());
        return r == null ? null : r.get("id", Long.class);
    }

    /** 그 집의 확인 전 추천. 없으면 null */
    public Record findOpen(long toUser) {
        return dsl.fetchOne("select " + COLS + "from neighbor_recommendation r join app_user u on u.id = r.from_user where r.to_user = ? and r.confirmed_at is null", toUser);
    }

    /** 집 주인이 확인: 행은 남기고 confirmed_at만 기록한다. 확인할 추천이 없으면 0 */
    public int confirm(long toUser, Instant now) {
        return dsl.execute("update neighbor_recommendation set confirmed_at = ?::timestamptz where to_user = ? and confirmed_at is null", now.toString(), toUser);
    }

    /** [나중에 읽을 책에 담기]: 내 확인 전 추천을 잠그고 담을 책 재료를 읽는다. 동시 확인·두 번째 담기는 기다린 뒤 null을 본다 */
    public Record lockOpen(long toUser) {
        return dsl.fetchOne("select id, isbn, title, author, cover_url, letter_total_pages from neighbor_recommendation where to_user = ? and confirmed_at is null for update", toUser);
    }

    /** 담기: 내 책에 잇고 확인까지 한 번에(칸이 빈다) */
    public int shelve(long id, long bookId, Instant now) {
        return dsl.execute("update neighbor_recommendation set recipient_book_id = ?, confirmed_at = ?::timestamptz where id = ?", bookId, now.toString(), id);
    }

    /** 쪽수에 도착한 내 편지를 처음 열린 것으로 기록한다(한 번 열리면 쪽수가 바뀌어도 열린 채) */
    public int openReached(long userId, Instant now) {
        return dsl.execute("update neighbor_recommendation r set letter_opened_at = ?::timestamptz from book b "
                + "where b.id = r.recipient_book_id and b.user_id = ? and r.to_user = ? and r.letter is not null and r.letter_opened_at is null "
                + "and b.current_page >= " + EFF_PAGE, now.toString(), userId, userId);
    }

    /** 내 책에 이어진 편지들. 내용은 서비스가 열린 것만 내보낸다 */
    public Result<Record> letters(long userId) {
        return dsl.fetch("select r.id, r.recipient_book_id as book_id, u.nickname as from_nickname, " + EFF_PAGE + " as page, r.letter_page, r.letter, "
                + "r.letter_opened_at, r.letter_read_at from neighbor_recommendation r join book b on b.id = r.recipient_book_id "
                + "join app_user u on u.id = r.from_user where b.user_id = ? and r.to_user = ? and r.letter is not null order by r.id", userId, userId);
    }

    /** 열린 내 편지만 읽음. 남의 편지·잠긴 편지·편지 없는 추천은 0 */
    public int markRead(long id, long userId, Instant now) {
        return dsl.execute("update neighbor_recommendation set letter_read_at = coalesce(letter_read_at, ?::timestamptz) "
                + "where id = ? and to_user = ? and recipient_book_id is not null and letter is not null and letter_opened_at is not null", now.toString(), id, userId);
    }
}
