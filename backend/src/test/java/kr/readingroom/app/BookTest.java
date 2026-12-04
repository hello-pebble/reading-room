package kr.readingroom.app;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.Map;
import org.junit.jupiter.api.Test;

class BookTest extends ApiTestBase {
    @Test
    void patchDistinguishesMissingAndNullAndRejectsStringPage() throws Exception {
        long u = newUser("alice");
        long id = put(u, Map.of("title", "책", "totalPages", 200));
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", 20)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalPages").value(200));
        mvc.perform(PATCH(u, "/books/" + id, java.util.Collections.singletonMap("totalPages", null)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.totalPages").doesNotExist());
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", "30")))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_PAGE"));
        mvc.perform(GET(u, "/books/" + id)).andExpect(jsonPath("$.currentPage").value(20));
    }

    @Test
    void sqlLookingTitleIsStoredLiterally() throws Exception {
        long u = newUser("alice");
        String title = "책'); drop table book; --";
        long id = put(u, Map.of("title", title));
        mvc.perform(GET(u, "/books/" + id)).andExpect(status().isOk()).andExpect(jsonPath("$.title").value(title));
        assertThat(dsl.fetchCount(dsl.selectFrom("book"))).isEqualTo(1);
    }

    @Test
    void laterBookMovesToSofaOnlyWhenSofaIsEmpty() throws Exception {
        long u = newUser("alice");
        long later = dsl.fetchOne("insert into book(user_id, title, status, total_pages) values (?, '나중에', 'LATER', 200) returning id", u).get(0, Long.class);
        long reading = put(u, Map.of("title", "읽는 중"));
        mvc.perform(POST(u, "/books/" + later + "/start", Map.of()))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("ALREADY_READING"));
        mvc.perform(POST(u, "/books/" + reading + "/drop", Map.of())).andExpect(status().isOk());
        mvc.perform(POST(u, "/books/" + later + "/start", Map.of()))
                .andExpect(status().isOk()).andExpect(jsonPath("$.id").value(later))
                .andExpect(jsonPath("$.status").value("READING")).andExpect(jsonPath("$.startedAt").exists());
        // 읽는 중인 책, 남의 책은 올릴 수 없다
        mvc.perform(POST(u, "/books/" + later + "/start", Map.of()))
                .andExpect(status().isConflict()).andExpect(jsonPath("$.error").value("NOT_LATER"));
        mvc.perform(POST(newUser("bob"), "/books/" + later + "/start", Map.of())).andExpect(status().isNotFound());
    }

    @Test
    void sofaNeedsTotalPagesOnCreateAndOnStart() throws Exception {   // 결정 #134
        long u = newUser("alice");
        mvc.perform(POST(u, "/books", Map.of("title", "쪽수 없음"))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("PAGES_REQUIRED"));
        mvc.perform(POST(u, "/books", Map.of("title", "쪽수 0", "totalPages", 0))).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("PAGES_REQUIRED"));
        mvc.perform(POST(u, "/books", Map.of("title", "나중에", "status", "LATER"))).andExpect(status().isCreated());   // 나중에 읽을 책은 쪽수 없이 담긴다
        long later = dsl.fetchOne("insert into book(user_id, title, status) values (?, '쪽수 모름', 'LATER') returning id", u).get(0, Long.class);
        mvc.perform(POST(u, "/books/" + later + "/start", Map.of())).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("PAGES_REQUIRED"));
        mvc.perform(POST(u, "/books/" + later + "/start", Map.of("totalPages", 320)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.status").value("READING")).andExpect(jsonPath("$.totalPages").value(320));
    }

    @Test
    void createWithLaterStatusAddsToLaterListEvenWhileReadingAndOnlyOncePerIsbn() throws Exception {
        long u = newUser("alice");
        put(u, Map.of("title", "읽는 중"));
        long id = body(mvc.perform(POST(u, "/books", Map.of("title", "데미안", "isbn", "9788937460449", "status", "LATER")))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.status").value("LATER"))
                .andExpect(jsonPath("$.currentPage").value(0)).andReturn()).get("id").asLong();
        // 같은 ISBN을 다시 담으면 새로 만들지 않는다
        mvc.perform(POST(u, "/books", Map.of("title", "데미안", "isbn", "9788937460449", "status", "LATER")))
                .andExpect(jsonPath("$.id").value(id));
        mvc.perform(GET(u, "/books?status=LATER")).andExpect(jsonPath("$.length()").value(1));
        mvc.perform(POST(u, "/books", Map.of("title", "x", "status", "DONE")))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_STATUS"));
    }

    @Test
    void bookCarriesItsReadMinutesAndRecordCountFromTheServer() throws Exception {
        long u = newUser("alice");
        long id = put(u, Map.of("title", "책"));
        mvc.perform(GET(u, "/books/" + id)).andExpect(jsonPath("$.readMinutes").value(0)).andExpect(jsonPath("$.readCount").value(0));
        mvc.perform(POST(u, "/sessions/manual", Map.of("minutes", 45))).andExpect(status().isCreated());
        mvc.perform(POST(u, "/sessions/manual", Map.of("minutes", 20, "daysAgo", 1))).andExpect(status().isCreated());
        mvc.perform(GET(u, "/books/" + id)).andExpect(jsonPath("$.readMinutes").value(65)).andExpect(jsonPath("$.readCount").value(2));
        mvc.perform(GET(u, "/books?status=READING")).andExpect(jsonPath("$[0].readMinutes").value(65));
    }

    @Test
    void bookFieldsAreCheckedOnTheServer() throws Exception {
        long u = newUser("alice");
        mvc.perform(POST(u, "/books", Map.of("totalPages", 100, "title", "책", "coverUrl", "javascript:alert(1)")))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_COVER"));
        mvc.perform(POST(u, "/books", Map.of("totalPages", 100, "title", "책", "coverUrl", "https://img/" + "a".repeat(1000))))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_COVER"));
        mvc.perform(POST(u, "/books", Map.of("totalPages", 100, "title", "책", "author", "가".repeat(201))))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_AUTHOR"));
        mvc.perform(POST(u, "/books", Map.of("totalPages", 100, "title", "책", "isbn", "97889-<script>")))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_ISBN"));
        assertThat(dsl.fetchCount(dsl.selectFrom("book"))).isZero();
        mvc.perform(POST(u, "/books", Map.of("totalPages", 100, "title", "책", "author", "헤세", "isbn", "978-89-374-6044-9", "coverUrl", "http://img/c.jpg")))
                .andExpect(status().isCreated()).andExpect(jsonPath("$.isbn").value("9788937460449"));
    }

    long put(long uid, Map<String, Object> b) throws Exception {
        if (!b.containsKey("totalPages") && !b.containsKey("status")) { b = new java.util.HashMap<>(b); b.put("totalPages", 100); }   // 소파에 올릴 때는 전체 쪽수가 필수 (결정 #134)
        return body(mvc.perform(POST(uid, "/books", b)).andExpect(status().isCreated()).andReturn()).get("id").asLong();
    }

    @Test
    void createPutsBookOnSofaAndOnlyOneReadingAllowed() throws Exception {
        long u = newUser("alice");
        mvc.perform(POST(u, "/books", Map.of("title", "데미안", "author", "헤세", "totalPages", 200, "isbn", "9788937460449")))
                .andExpect(status().isCreated())
                .andExpect(jsonPath("$.status").value("READING"))
                .andExpect(jsonPath("$.currentPage").value(0))
                .andExpect(jsonPath("$.percent").value(0))
                .andExpect(jsonPath("$.startedAt").exists());
        mvc.perform(POST(u, "/books", Map.of("totalPages", 100, "title", "두번째"))).andExpect(status().isConflict());
        // 다른 사용자는 따로 올릴 수 있다
        put(newUser("bob"), Map.of("title", "다른 책"));
        // 제목이 없으면 400
        mvc.perform(POST(newUser("carol"), "/books", Map.of("author", "x"))).andExpect(status().isBadRequest());
    }

    @Test
    void directPageInputCanLowerButNegativeIsIgnoredAndPercentIsServerComputed() throws Exception {
        long u = newUser("alice");
        long id = put(u, Map.of("title", "책", "totalPages", 300));
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", 150)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.currentPage").value(150)).andExpect(jsonPath("$.percent").value(50));
        // 소파의 현재 쪽 칸에 직접 쓴 값은 오타 정정으로 줄일 수 있다 (결정 #132). 메모 등 자동 올림만 줄지 않는다
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", 30)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.currentPage").value(30)).andExpect(jsonPath("$.percent").value(10));
        mvc.perform(GET(u, "/books/" + id)).andExpect(jsonPath("$.currentPage").value(30));   // 새로고침해도 그대로
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", -5)))
                .andExpect(status().isOk()).andExpect(jsonPath("$.currentPage").value(30));   // 음수는 무시
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", 0))).andExpect(jsonPath("$.currentPage").value(0));
        // 소수는 반올림(메모의 쪽과 같은 규칙), 전체 쪽수(300)를 넘으면 전체 쪽수까지, 전체 쪽수가 없으면 9999까지
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", 30.6))).andExpect(jsonPath("$.currentPage").value(31));
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", 123456))).andExpect(jsonPath("$.currentPage").value(300));
        long free = put(u, Map.of("title", "쪽수 모르는 책", "status", "LATER"));
        mvc.perform(PATCH(u, "/books/" + free, Map.of("currentPage", 123456))).andExpect(jsonPath("$.currentPage").value(9999));
    }

    @Test
    void totalPagesRangeAndOverTotalCapsPercent() throws Exception {
        long u = newUser("alice");
        long id = put(u, Map.of("title", "책", "status", "LATER"));
        // 전체 쪽수가 없으면 percent는 null
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", 30)))
                .andExpect(jsonPath("$.totalPages").doesNotExist()).andExpect(jsonPath("$.percent").doesNotExist());
        mvc.perform(PATCH(u, "/books/" + id, Map.of("totalPages", 100)))
                .andExpect(jsonPath("$.totalPages").value(100)).andExpect(jsonPath("$.percent").value(30));
        // 현재 쪽 칸에 전체보다 큰 값을 쓰면 전체 쪽수까지로 자른다 (결정 #133)
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", 130)))
                .andExpect(jsonPath("$.currentPage").value(100)).andExpect(jsonPath("$.percent").value(100));
        // 전체 쪽수만 줄이면 읽은 쪽은 건드리지 않는다(칸을 고쳐 쓰는 도중에 읽은 기록이 지워지지 않게). 퍼센트만 100으로 막는다
        mvc.perform(PATCH(u, "/books/" + id, Map.of("totalPages", 80)))
                .andExpect(jsonPath("$.currentPage").value(100)).andExpect(jsonPath("$.percent").value(100));
        // 상한 9999, 0·음수는 비운 것
        mvc.perform(PATCH(u, "/books/" + id, Map.of("totalPages", 50000))).andExpect(jsonPath("$.totalPages").value(9999));
        mvc.perform(PATCH(u, "/books/" + id, Map.of("totalPages", 0))).andExpect(jsonPath("$.totalPages").doesNotExist());
        mvc.perform(PATCH(u, "/books/" + id, Map.of("totalPages", -3))).andExpect(jsonPath("$.totalPages").doesNotExist());
        mvc.perform(PATCH(u, "/books/" + id, Map.of("currentPage", "abc"))).andExpect(status().isBadRequest());
    }

    @Test
    void listFiltersByStatusAndHidesOthersBooks() throws Exception {
        long a = newUser("alice"), b = newUser("bob");
        long id = put(a, Map.of("title", "앨리스 책"));
        dsl.execute("insert into book(user_id, title, status, finished_at) values (?, '다 읽음', 'DONE', now())", a);
        dsl.execute("insert into book(user_id, title, status) values (?, '나중에', 'LATER')", a);
        JsonNode reading = body(mvc.perform(GET(a, "/books?status=READING")).andExpect(status().isOk()).andReturn());
        assertThat(reading).hasSize(1);
        assertThat(reading.get(0).get("title").asText()).isEqualTo("앨리스 책");
        assertThat(body(mvc.perform(GET(a, "/books?status=DONE")).andReturn())).hasSize(1);
        assertThat(body(mvc.perform(GET(a, "/books")).andReturn())).hasSize(3);
        assertThat(body(mvc.perform(GET(b, "/books")).andReturn())).isEmpty();
        mvc.perform(GET(a, "/books?status=WRONG")).andExpect(status().isBadRequest());
        // 남의 책은 404
        mvc.perform(GET(b, "/books/" + id)).andExpect(status().isNotFound());
        mvc.perform(PATCH(b, "/books/" + id, Map.of("currentPage", 5))).andExpect(status().isNotFound());
    }
}
