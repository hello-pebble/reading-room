package kr.readingroom.app;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.node.ObjectNode;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/**
 * 내 책장 JSON 백업·복원 (결정 #106): 내보내기 → 빈 책장에 복원 → 다시 내보내기가 같고, 기록이 있는 책장·잘못된 파일은 아무것도 바꾸지 않는다.
 * 테스트 시각은 2026-11-17T03:00Z(한국 정오).
 */
class BackupTest extends ApiTestBase {

    /** 네 상태 책·같은 ISBN 두 권·쪽수 없는 책·한글/이모지/HTML 메모·한국 자정 경계·겹친 스탠드/모닥불·과거 월 목표 이력. 빠져야 할 것도 섞는다 */
    long seeded() throws Exception {
        long u = newUser("alice");
        long reading = book(u, "'978A', '읽는 책', '저자', 'https://img/1.jpg', 320, 120, 'READING', null, null, '2026-11-01T00:00:00Z', null");
        long done1 = book(u, "'978B', '두 번 읽은 책', null, null, 200, 200, 'DONE', 5, '좋았다 😀', '2026-10-01T00:00:00Z', '2026-10-10T00:00:00Z'");
        book(u, "'978B', '두 번 읽은 책', null, null, 200, 210, 'DONE', 4, null, '2026-11-02T00:00:00Z', '2026-11-05T00:00:00Z'"); // 현재 쪽 > 전체 쪽도 서버가 저장할 수 있다
        book(u, "null, '쪽수 없는 책', null, null, null, 0, 'DROPPED', null, null, null, null");
        book(u, "null, '나중에', null, null, null, 0, 'LATER', null, null, null, null");
        dsl.execute("insert into book_note(book_id, type, content, page, created_at) values (?, 'MEMO', '한글 메모 😀', null, '2026-11-02T01:00:00Z'), (?, 'QUOTE', '<script>alert(1)</script>', 10, '2026-11-02T02:00:00Z')", reading, reading);
        // 한국 23:50 → 00:20 (자정 경계), 겹치는 직접 기록, 실행 중(빠짐)
        dsl.execute("""
                insert into reading_session(user_id, book_id, started_at, ended_at, last_check_at, status, source, ended_by, start_page, end_page, memo) values
                (?, ?, '2026-11-16T14:50:00Z', '2026-11-16T15:20:00Z', '2026-11-16T15:20:00Z', 'DONE', 'TIMER', 'LAMP', 100, 120, '밤에'),
                (?, ?, '2026-11-16T15:00:00Z', '2026-11-16T16:00:00Z', '2026-11-16T16:00:00Z', 'DONE', 'MANUAL', 'MANUAL', null, null, null),
                (?, ?, '2026-11-17T02:00:00Z', null, '2026-11-17T02:30:00Z', 'RUNNING', 'TIMER', null, null, null, null)""",
                u, reading, u, done1, u, reading);
        dsl.execute("insert into camp_stay(user_id, room_id, entered_at, left_at) values (?, 7, '2026-11-16T15:10:00Z', '2026-11-16T15:40:00Z'), (?, 8, '2026-11-17T02:50:00Z', null)", u, u);
        dsl.execute("insert into book_room_archive(user_id, book_id, room_id, room_title, opened_at, closed_at, snapshot, imported_at) values (?, ?, 7, '방', now(), now(), '{}', now())", u, done1);
        dsl.execute("insert into monthly_goal(user_id, year_month, goal, changes, updated_at) values (?, '2026-10', 2, '[{\"at\":\"2026-10-03\",\"from\":1,\"to\":2}]', '2026-10-03T01:00:00Z'), (?, '2026-11', 3, '[]', '2026-11-01T01:00:00Z')", u, u);
        return u;
    }

    long book(long u, String values) {
        return dsl.fetchOne("insert into book(user_id, isbn, title, author, cover_url, total_pages, current_page, status, rating, one_line_review, started_at, finished_at) values (" + u + ", " + values + ") returning id").get(0, Long.class);
    }

    ObjectNode export(long u) throws Exception {
        return (ObjectNode) body(mvc.perform(GET(u, "/me/backup")).andExpect(status().isOk()).andReturn());
    }

    ResultActions send(long u, String path, String raw) throws Exception {
        return mvc.perform(as(u, post(path)).contentType(MediaType.APPLICATION_JSON).content(raw));
    }

    static JsonNode content(ObjectNode f) {
        ObjectNode c = f.deepCopy();
        c.remove("backupId");
        c.remove("exportedAt");
        return c;
    }

    int books(long u) {
        return dsl.fetchOne("select count(*) from book where user_id = ?", u).get(0, Integer.class);
    }

    @Test
    void exportThenRestoreIntoAnEmptyShelfGivesTheSameBackup() throws Exception {
        long a = seeded();
        long friend = newUser("frien");
        dsl.execute("insert into friendship(user_lo, user_hi, requester, status, requested_at, accepted_at) values (?, ?, ?, 'ACCEPTED', now(), now())",
                Math.min(a, friend), Math.max(a, friend), a);
        ObjectNode file = export(a);
        assertThat(file.toString()).doesNotContain(publicId(friend)).doesNotContainIgnoringCase("friend"); // 친구 관계는 백업에 담지 않는다 (결정 #107)
        assertThat(file.get("format").asText()).isEqualTo("reading-room-backup");
        assertThat(file.get("books")).hasSize(5);
        assertThat(file.toString()).doesNotContain("\"id\"").doesNotContain("userId").doesNotContain("snapshot");
        assertThat(file.get("books").get(0).get("records")).hasSize(1); // 실행 중 스탠드는 빠진다
        assertThat(file.get("campStays")).hasSize(1); // 열린 모닥불은 빠진다
        assertThat(file.get("books").get(0).get("notes").get(1).get("content").asText()).isEqualTo("<script>alert(1)</script>");

        long b = newUser("bob");
        mvc.perform(GET(b, "/me/goal")).andExpect(status().isOk()); // 가입 기본 목표 1행은 빈 책장으로 본다
        assertThat(export(b).get("books")).isEmpty(); // 다른 사람 기록이 섞이지 않는다

        send(b, "/me/backup/preview", file.toString()).andExpect(status().isOk())
                .andExpect(jsonPath("$.books").value(5)).andExpect(jsonPath("$.notes").value(2))
                .andExpect(jsonPath("$.records").value(2)).andExpect(jsonPath("$.campStays").value(1)).andExpect(jsonPath("$.monthlyGoals").value(2));
        assertThat(books(b)).isZero(); // 미리보기는 쓰지 않는다
        send(b, "/me/backup/import", file.toString()).andExpect(status().isOk()).andExpect(jsonPath("$.books").value(5));

        assertThat(content(export(b))).isEqualTo(content(file));
        assertThat(content(export(a))).isEqualTo(content(file)); // 원래 계정은 그대로
        assertThat(dsl.fetchOne("select count(*) from friendship").get(0, Integer.class)).isEqualTo(1); // 복원은 친구 관계를 만들거나 옮기지 않는다
        assertThat(dsl.fetchOne("select count(*) from friendship where ? in (user_lo, user_hi)", b).get(0, Integer.class)).isZero();
    }

    @Test
    void retryingTheSameFileReturnsTheFirstResultAndAReusedIdWithOtherContentIsRefused() throws Exception {
        ObjectNode file = export(seeded());
        long b = newUser("bob");
        send(b, "/me/backup/import", file.toString()).andExpect(status().isOk());
        send(b, "/me/backup/import", file.toString()).andExpect(status().isOk()).andExpect(jsonPath("$.books").value(5));
        assertThat(books(b)).isEqualTo(5);

        ((ObjectNode) file.get("books").get(0)).put("title", "바꾼 제목");
        send(b, "/me/backup/import", file.toString()).andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("BACKUP_ID_REUSED"));
        assertThat(books(b)).isEqualTo(5);
    }

    @Test
    void aShelfWithRecordsIsNotTouched() throws Exception {
        ObjectNode file = export(seeded());
        long b = newUser("bob");
        book(b, "null, '내 책', null, null, null, 0, 'LATER', null, null, null, null");
        send(b, "/me/backup/preview", file.toString()).andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("NOT_EMPTY"));
        send(b, "/me/backup/import", file.toString()).andExpect(status().isConflict());
        assertThat(books(b)).isEqualTo(1);
    }

    @Test
    void aBadFileChangesNothing() throws Exception {
        ObjectNode file = export(seeded());
        long b = newUser("bob");
        mvc.perform(post("/me/backup/import").contentType(MediaType.APPLICATION_JSON).content(file.toString())).andExpect(status().isUnauthorized());

        ObjectNode twoReading = file.deepCopy();
        ((ObjectNode) twoReading.get("books").get(4)).put("status", "READING");
        send(b, "/me/backup/import", twoReading.toString()).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_BACKUP"));

        ObjectNode v2 = file.deepCopy().put("version", 2);
        send(b, "/me/backup/import", v2.toString()).andExpect(status().isBadRequest());
        send(b, "/me/backup/import", "{\"format\":").andExpect(status().isBadRequest());
        send(b, "/me/backup/import", "{\"pad\":\"" + "x".repeat(10 * 1024 * 1024) + "\"}").andExpect(status().isPayloadTooLarge());

        ObjectNode future = file.deepCopy();
        ((ObjectNode) future.get("monthlyGoals").get(1)).put("month", "2026-12");
        send(b, "/me/backup/import", future.toString()).andExpect(status().isBadRequest());
        assertThat(books(b)).isZero();
        assertThat(dsl.fetchOne("select count(*) from idempotency_key").get(0, Integer.class)).isZero();

        ObjectNode js = file.deepCopy();
        ((ObjectNode) js.get("books").get(0)).put("coverUrl", "javascript:alert(1)");
        send(b, "/me/backup/import", js.toString()).andExpect(status().isOk());
        assertThat(dsl.fetchOne("select cover_url from book where user_id = ? and title = '읽는 책'", b).get(0, String.class)).isNull(); // 기본 표지
    }
}
