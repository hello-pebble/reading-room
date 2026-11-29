package kr.readingroom.app;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;

/**
 * 쪽수 책갈피 편지 (결정 #108): 친구 집에 꽂은 책에 "N쪽에 열리는" 쪽지를 끼운다. 받은 사람이 [나중에 읽을 책에 담기]로 자기 책에 잇고,
 * 그 책을 N쪽(판본이 다르면 비율로 올림한 쪽)까지 읽어야 내용이 열린다. 보낸 사람은 열렸는지 알 수 없다.
 */
class LetterTest extends ApiTestBase {
    static final String SECRET = "120쪽 그 장면에서 울었어 <b>진짜</b> 😢";

    long alice, bobby;

    void friends() throws Exception {
        alice = newUser("alice");
        bobby = newUser("bobby");
        dsl.execute("insert into friendship(user_lo, user_hi, requester, status, requested_at, accepted_at) values (?, ?, ?, 'ACCEPTED', now(), now())",
                Math.min(alice, bobby), Math.max(alice, bobby), alice);
    }

    long book(long uid, String isbn, Integer total, int current, String status) {
        return dsl.fetchOne("insert into book(user_id, isbn, title, author, total_pages, current_page, status) values (?, ?, '데미안', '헤세', ?, ?, ?) returning id",
                uid, isbn, total, current, status).get("id", Long.class);
    }

    JsonNode recommend(long from, long to, long bookId, String letter, Integer page, int expect) throws Exception {
        Map<String, Object> b = new HashMap<>();
        b.put("bookId", bookId);
        if (letter != null) b.put("letter", letter);
        if (page != null) b.put("letterPage", page);
        return body(mvc.perform(POST(from, "/neighbors/" + publicId(to) + "/recommendation", b)).andExpect(status().is(expect)).andReturn());
    }

    String raw(long uid, String url) throws Exception {
        return mvc.perform(GET(uid, url)).andReturn().getResponse().getContentAsString();
    }

    JsonNode letters(long uid) throws Exception {
        return body(mvc.perform(GET(uid, "/me/letters")).andExpect(status().isOk()).andReturn());
    }

    long shelve(long uid) throws Exception {
        return body(mvc.perform(POST(uid, "/me/recommendation/shelve", Map.of())).andExpect(status().isOk()).andReturn()).get("bookId").asLong();
    }

    void page(long uid, long bookId, int page) throws Exception {
        mvc.perform(PATCH(uid, "/books/" + bookId, Map.of("currentPage", page))).andExpect(status().isOk());
    }

    long sofa(long uid, long laterId) throws Exception {
        return body(mvc.perform(POST(uid, "/books", Map.of("title", "데미안", "laterBookId", laterId))).andExpect(status().isCreated()).andReturn()).get("id").asLong();
    }

    @Test
    void theLetterStaysHiddenUntilThePageAndTheSenderNeverLearnsItOpened() throws Exception {
        friends();
        long given = book(alice, "9788937460449", 300, 300, "DONE");
        JsonNode sent = recommend(alice, bobby, given, "  " + SECRET + "  ", 120, 201);
        assertThat(sent.get("letterPage").asInt()).isEqualTo(120);
        assertThat(sent.toString()).doesNotContain("울었어");

        // 받은 카드: 열릴 쪽만 보이고 내용은 어디에도 없다
        assertThat(raw(bobby, "/me/recommendation")).contains("\"letterPage\":120").doesNotContain("울었어");
        assertThat(raw(alice, "/neighbors/" + publicId(bobby))).doesNotContain("울었어");

        // 담기: 나중에 읽을 책을 새로 만들고(보낸 책의 쪽수) 칸을 비운다. 다시 담으면 404
        JsonNode shelved = body(mvc.perform(POST(bobby, "/me/recommendation/shelve", Map.of())).andExpect(status().isOk()).andReturn());
        long mine = shelved.get("bookId").asLong();
        assertThat(shelved.get("created").asBoolean()).isTrue();
        assertThat(dsl.fetchOne("select status from book where id = ?", mine).get(0, String.class)).isEqualTo("LATER");
        assertThat(dsl.fetchOne("select total_pages from book where id = ?", mine).get(0, Integer.class)).isEqualTo(300);
        mvc.perform(POST(bobby, "/me/recommendation/shelve", Map.of())).andExpect(status().isNotFound());
        mvc.perform(GET(bobby, "/me/recommendation")).andExpect(status().isNoContent());

        JsonNode locked = letters(bobby).get(0);
        assertThat(locked.get("bookId").asLong()).isEqualTo(mine);
        assertThat(locked.get("fromNickname").asText()).isEqualTo("alice");
        assertThat(locked.get("page").asInt()).isEqualTo(120);
        assertThat(locked.get("opened").asBoolean()).isFalse();
        assertThat(locked.get("content").isNull()).isTrue();
        assertThat(raw(bobby, "/me/letters")).doesNotContain("울었어");
        long id = locked.get("id").asLong();
        mvc.perform(POST(bobby, "/me/letters/" + id + "/read", Map.of())).andExpect(status().isNotFound());    // 잠긴 편지는 읽음 표시도 안 된다

        // 책장의 [소파에 올리기]는 같은 책을 읽는 중으로 바꾼다(편지가 따라온다)
        assertThat(sofa(bobby, mine)).isEqualTo(mine);
        page(bobby, mine, 119);
        assertThat(letters(bobby).get(0).get("opened").asBoolean()).isFalse();
        page(bobby, mine, 120);
        JsonNode open = letters(bobby).get(0);
        assertThat(open.get("opened").asBoolean()).isTrue();
        assertThat(open.get("content").asText()).isEqualTo(SECRET);                                            // 앞뒤 공백을 뺀 값, HTML은 글자 그대로
        assertThat(open.get("read").asBoolean()).isFalse();

        // 한 번 열리면 열리는 쪽이 현재 쪽보다 뒤로 가도(전체 쪽수를 늘림) 열린 채
        mvc.perform(PATCH(bobby, "/books/" + mine, Map.of("totalPages", 900))).andExpect(status().isOk());
        assertThat(letters(bobby).get(0).get("page").asInt()).isEqualTo(360);
        assertThat(letters(bobby).get(0).get("opened").asBoolean()).isTrue();
        mvc.perform(POST(bobby, "/me/letters/" + id + "/read", Map.of())).andExpect(status().isNoContent());
        assertThat(letters(bobby).get(0).get("read").asBoolean()).isTrue();

        // 보낸 사람에게는 열림 여부를 주는 길이 없다
        assertThat(letters(alice)).isEmpty();
        mvc.perform(POST(alice, "/me/letters/" + id + "/read", Map.of())).andExpect(status().isNotFound());
        assertThat(raw(alice, "/neighbors/" + publicId(bobby))).doesNotContain("opened").doesNotContain("울었어");
    }

    @Test
    void aDifferentEditionConvertsThePageRoundingUp() throws Exception {
        friends();
        long given = book(alice, "9780000000001", 320, 320, "DONE");
        long mine = book(bobby, "9780000000001", 300, 0, "READING");                                        // 같은 책, 다른 판본(300쪽)
        recommend(alice, bobby, given, "여기!", 120, 201);
        JsonNode shelved = body(mvc.perform(POST(bobby, "/me/recommendation/shelve", Map.of())).andExpect(status().isOk()).andReturn());
        assertThat(shelved.get("bookId").asLong()).isEqualTo(mine);
        assertThat(shelved.get("created").asBoolean()).isFalse();
        assertThat(letters(bobby).get(0).get("page").asInt()).isEqualTo(113);                                   // 120 × 300 / 320 = 112.5 → 113
        assertThat(letters(bobby).get(0).get("sentPage").asInt()).isEqualTo(120);
        page(bobby, mine, 112);
        assertThat(letters(bobby).get(0).get("opened").asBoolean()).isFalse();
        page(bobby, mine, 113);
        assertThat(letters(bobby).get(0).get("opened").asBoolean()).isTrue();
    }

    @Test
    void shelvingWorksWithoutIsbnOrLetterAndNeverAttachesToADroppedCopy() throws Exception {
        friends();
        // 편지 없는 추천도 담을 수 있고, 새 책은 보낸 책의 쪽수를 잃지 않는다
        recommend(alice, bobby, book(alice, null, 250, 10, "READING"), null, null, 201);
        long plain = shelve(bobby);
        assertThat(dsl.fetchOne("select total_pages from book where id = ?", plain).get(0, Integer.class)).isEqualTo(250);
        assertThat(letters(bobby)).isEmpty();

        // ISBN 없는 책의 편지: [소파에 올리기](laterBookId)로 같은 책을 읽어 열린다
        recommend(alice, bobby, book(alice, null, 100, 100, "DONE"), "10쪽!", 10, 201);
        long later = shelve(bobby);
        assertThat(sofa(bobby, later)).isEqualTo(later);
        page(bobby, later, 10);
        assertThat(letters(bobby).get(0).get("content").asText()).isEqualTo("10쪽!");

        // 같은 ISBN이 포기한 책뿐이면 그 책이 아니라 새 나중에 읽을 책에 잇는다
        long dropped = book(bobby, "9780000000002", 200, 30, "DROPPED");
        recommend(alice, bobby, book(alice, "9780000000002", 200, 200, "DONE"), "다시 읽어 봐", 50, 201);
        long target = shelve(bobby);
        assertThat(target).isNotEqualTo(dropped);
        assertThat(dsl.fetchOne("select status from book where id = ?", target).get(0, String.class)).isEqualTo("LATER");
    }

    @Test
    void lettersAreValidatedAndSurviveUnfriending() throws Exception {
        friends();
        long given = book(alice, "9780000000003", 300, 300, "DONE");
        assertThat(recommend(alice, bobby, given, "편지만", null, 400).get("error").asText()).isEqualTo("BAD_LETTER");
        assertThat(recommend(alice, bobby, given, null, 10, 400).get("error").asText()).isEqualTo("BAD_LETTER");
        assertThat(recommend(alice, bobby, given, "   ", 10, 400).get("error").asText()).isEqualTo("BAD_LETTER");
        assertThat(recommend(alice, bobby, given, "가".repeat(301), 10, 400).get("error").asText()).isEqualTo("BAD_LETTER");
        assertThat(recommend(alice, bobby, given, "x", 0, 400).get("error").asText()).isEqualTo("BAD_LETTER_PAGE");
        assertThat(recommend(alice, bobby, given, "x", 301, 400).get("error").asText()).isEqualTo("BAD_LETTER_PAGE");    // 보낸 책은 300쪽
        assertThat(dsl.fetchOne("select count(*) from neighbor_recommendation").get(0, Integer.class)).isZero();
        recommend(alice, bobby, given, "😀".repeat(300), 300, 201);                                             // 이모지 300개는 300자

        // 담고 나서 친구를 지워도 받은 편지는 남고 열 수 있다. 보낸 사람이 보는 집 모습은 확인만 한 것과 같다
        assertThat(raw(alice, "/neighbors/" + publicId(bobby))).contains("\"occupied\":true");
        long mine = shelve(bobby);
        assertThat(raw(alice, "/neighbors/" + publicId(bobby)))
                .isEqualTo("{\"publicId\":\"" + publicId(bobby) + "\",\"nickname\":\"bobby\",\"occupied\":false,\"mine\":false,\"book\":null}");
        mvc.perform(DELETE(bobby, "/friends/" + publicId(alice))).andExpect(status().isNoContent());
        sofa(bobby, mine);
        page(bobby, mine, 300);
        assertThat(letters(bobby).get(0).get("opened").asBoolean()).isTrue();

        // 남의 책·나중에 읽을 책이 아닌 책은 소파에 올릴 수 없고, 소파가 차 있으면 기존 409
        long other = book(alice, null, 10, 0, "LATER");
        mvc.perform(POST(bobby, "/books", Map.of("title", "남의 책", "laterBookId", other))).andExpect(status().isNotFound());
        mvc.perform(POST(bobby, "/books", Map.of("title", "읽는 책", "laterBookId", mine))).andExpect(status().isNotFound());
        long another = book(bobby, null, 10, 0, "LATER");
        mvc.perform(POST(bobby, "/books", Map.of("title", "또", "laterBookId", another))).andExpect(status().isConflict())
                .andExpect(jsonPath("$.error").value("ALREADY_READING"));
        mvc.perform(get("/me/letters")).andExpect(status().isUnauthorized());
    }
}
