package kr.readingroom.app.backup;

import org.jooq.DSLContext;
import org.jooq.Record;
import org.jooq.Result;
import org.springframework.stereotype.Repository;

/** 책장 백업(결정 #106)의 SQL만 담당한다. 검증·트랜잭션 경계는 BackupService에서 관리한다. 순서는 모두 id asc(왕복 결과가 같게). */
@Repository
public class BackupRepository {
    private final DSLContext dsl;

    public BackupRepository(DSLContext dsl) {
        this.dsl = dsl;
    }

    public Result<Record> books(long userId) {
        return dsl.fetch("select * from book where user_id = ? order by id", userId);
    }

    public Result<Record> notes(long userId) {
        return dsl.fetch("select n.* from book_note n join book b on b.id = n.book_id where b.user_id = ? order by n.id", userId);
    }

    /** 끝난 독서 기록만 (실행 중·확인 대기·폐기 제외) */
    public Result<Record> records(long userId) {
        return dsl.fetch("select * from reading_session where user_id = ? and status = 'DONE' order by id", userId);
    }

    /** 닫힌 모닥불 구간만 */
    public Result<Record> campStays(long userId) {
        return dsl.fetch("select entered_at, left_at from camp_stay where user_id = ? and left_at is not null order by id", userId);
    }

    public Result<Record> goals(long userId) {
        return dsl.fetch("select year_month, goal, changes::text as changes, updated_at from monthly_goal where user_id = ? order by year_month", userId);
    }

    /**
     * 빈 책장: 책·독서 세션(모든 상태)·모닥불(열린 것 포함)·공유방 참여·개설·받은 추천이 없고,
     * 월 목표는 없거나 가입 때 자동으로 만든 변경 없는 1행뿐이다.
     */
    public boolean isEmpty(long userId) {
        return dsl.fetchOne("""
                select not exists (select 1 from book where user_id = ?)
                   and not exists (select 1 from reading_session where user_id = ?)
                   and not exists (select 1 from camp_stay where user_id = ?)
                   and not exists (select 1 from room_participant where user_id = ?)
                   and not exists (select 1 from shared_room where created_by = ?)
                   and not exists (select 1 from neighbor_recommendation where to_user = ?)
                   and (select count(*) from monthly_goal where user_id = ?) <= 1
                   and not exists (select 1 from monthly_goal where user_id = ? and changes <> '[]'::jsonb)""",
                userId, userId, userId, userId, userId, userId, userId, userId).get(0, Boolean.class);
    }

    public int deleteGoals(long userId) {
        return dsl.execute("delete from monthly_goal where user_id = ?", userId);
    }

    public long insertBook(long userId, BackupService.Book b) {
        return dsl.fetchOne("""
                insert into book(user_id, isbn, title, author, cover_url, total_pages, current_page, status, rating, one_line_review, started_at, finished_at, created_at)
                values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?::timestamptz, ?::timestamptz, ?::timestamptz) returning id""",
                userId, b.isbn(), b.title(), b.author(), b.coverUrl(), b.totalPages(), b.currentPage(), b.status(), b.rating(), b.oneLineReview(),
                str(b.startedAt()), str(b.finishedAt()), b.createdAt().toString()).get(0, Long.class);
    }

    public int insertNote(long bookId, BackupService.Note n) {
        return dsl.execute("insert into book_note(book_id, type, content, page, created_at) values (?, ?, ?, ?, ?::timestamptz)",
                bookId, n.type(), n.content(), n.page(), n.createdAt().toString());
    }

    public int insertRecord(long userId, long bookId, BackupService.Rec r) {
        return dsl.execute("""
                insert into reading_session(user_id, book_id, started_at, ended_at, last_check_at, status, source, ended_by, start_page, end_page, memo)
                values (?, ?, ?::timestamptz, ?::timestamptz, ?::timestamptz, 'DONE', ?, ?, ?, ?, ?)""",
                userId, bookId, r.startedAt().toString(), r.endedAt().toString(), r.endedAt().toString(), r.source(), r.endedBy(), r.startPage(), r.endPage(), r.memo());
    }

    /** 방은 복원하지 않는다: room_id는 외래키가 없고 합산은 시각만 쓰므로 0을 넣는다 */
    public int insertCampStay(long userId, BackupService.Stay s) {
        return dsl.execute("insert into camp_stay(user_id, room_id, entered_at, left_at) values (?, 0, ?::timestamptz, ?::timestamptz)",
                userId, s.enteredAt().toString(), s.leftAt().toString());
    }

    public int insertGoal(long userId, BackupService.Goal g, String changes) {
        return dsl.execute("insert into monthly_goal(user_id, year_month, goal, changes, updated_at) values (?, ?, ?, ?::jsonb, ?::timestamptz)",
                userId, g.month(), g.goal(), changes, g.updatedAt().toString());
    }

    private static String str(Object o) {
        return o == null ? null : o.toString();
    }
}
