package kr.readingroom.app;

import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.time.Duration;
import java.util.Map;
import org.junit.jupiter.api.Test;

/** 책별 독서 기록 목록 GET /sessions?bookId= (결정 #125): 스탠드 창의 "최근 기록"이 새로고침해도 서버 기록을 보인다 */
class SessionListTest extends ApiTestBase {
    long sofa(long u) throws Exception {
        return body(mvc.perform(POST(u, "/books", Map.of("title", "책", "totalPages", 300))).andReturn()).get("id").asLong();
    }

    long timer(long u, long minutes) throws Exception {
        long id = body(mvc.perform(POST(u, "/sessions/start", Map.of())).andReturn()).get("id").asLong();
        clock.advance(Duration.ofMinutes(minutes));
        mvc.perform(POST(u, "/sessions/" + id + "/stop", Map.of()));
        return id;
    }

    @Test
    void listsMyFinishedRecordsOfThatBookNewestFirst() throws Exception {
        long u = newUser("alice");
        long book = sofa(u);
        mvc.perform(POST(u, "/sessions/manual", Map.of("minutes", 30, "daysAgo", 1)));   // 어제 12:00~12:30
        long t1 = timer(u, 20);                                                            // 오늘, 스탠드 20분
        long tooShort = body(mvc.perform(POST(u, "/sessions/start", Map.of())).andReturn()).get("id").asLong();
        clock.advance(Duration.ofSeconds(30));
        mvc.perform(POST(u, "/sessions/" + tooShort + "/stop", Map.of()));               // 1분 미만은 버려진다(DISCARDED)
        clock.advance(Duration.ofMinutes(5));
        long t2 = timer(u, 10);
        mvc.perform(POST(u, "/sessions/start", Map.of()));                                // 켜져 있는 스탠드(RUNNING)는 목록에 없다

        mvc.perform(GET(u, "/sessions?bookId=" + book))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.length()").value(3))
                .andExpect(jsonPath("$[0].id").value(t2)).andExpect(jsonPath("$[0].minutes").value(10)).andExpect(jsonPath("$[0].source").value("TIMER"))
                .andExpect(jsonPath("$[1].id").value(t1)).andExpect(jsonPath("$[1].minutes").value(20))
                .andExpect(jsonPath("$[2].source").value("MANUAL")).andExpect(jsonPath("$[2].minutes").value(30))
                .andExpect(jsonPath("$[2].bookId").value(book));
        mvc.perform(GET(u, "/sessions?bookId=" + book + "&limit=2")).andExpect(jsonPath("$.length()").value(2))
                .andExpect(jsonPath("$[0].id").value(t2));
    }

    @Test
    void othersRecordsAreNotShown() throws Exception {
        long a = newUser("alice"), b = newUser("bob");
        long book = sofa(a);
        timer(a, 15);
        mvc.perform(GET(b, "/sessions?bookId=" + book)).andExpect(status().isOk()).andExpect(jsonPath("$.length()").value(0));
    }

    @Test
    void badQueryIs400() throws Exception {
        long u = newUser("alice");
        long book = sofa(u);
        mvc.perform(GET(u, "/sessions")).andExpect(status().isBadRequest());
        mvc.perform(GET(u, "/sessions?bookId=" + book + "&limit=0")).andExpect(status().isBadRequest());
        mvc.perform(GET(u, "/sessions?bookId=" + book + "&limit=51")).andExpect(status().isBadRequest());
        mvc.perform(GET(u, "/sessions?bookId=abc")).andExpect(status().isBadRequest());
    }
}
