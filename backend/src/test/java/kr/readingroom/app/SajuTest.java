package kr.readingroom.app;

import static org.assertj.core.api.Assertions.assertThat;
import static org.hamcrest.Matchers.nullValue;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;
import org.springframework.test.web.servlet.request.MockMvcRequestBuilders;

/** 사주방 결과 저장·공개 (결정 #151). 서버는 오행 코드 두 개만 받고 2027-02-28(한국 시간)까지만 내보낸다. */
class SajuTest extends ApiTestBase {
    ResultActions save(long uid, String day, String lacking) throws Exception {
        return mvc.perform(PUT(uid, "/me/saju", Map.of("dayElement", day, "lackingElement", lacking)));
    }

    /** at(JSON 경로)의 saju가 그 값인지 */
    static void expectSaju(ResultActions r, String at, String day, String lacking) throws Exception {
        r.andExpect(status().isOk()).andExpect(jsonPath(at + ".dayElement").value(day)).andExpect(jsonPath(at + ".lackingElement").value(lacking));
    }

    int rows() {
        return dsl.fetchOne("select count(*) as n from saju_result").get("n", Integer.class);
    }

    @Test
    void savedResultIsVisibleToOthersAndOverwritten() throws Exception {
        long a = newUser("alice"), b = newUser("bobby"), c = newUser("carol");
        mvc.perform(GET(a, "/me/saju")).andExpect(status().isOk()).andExpect(jsonPath("$.saju").value(nullValue()));
        expectSaju(save(a, "WOOD", "FIRE"), "$.saju", "WOOD", "FIRE");
        expectSaju(save(a, "METAL", "WATER"), "$.saju", "METAL", "WATER");
        expectSaju(mvc.perform(GET(a, "/me/saju")), "$.saju", "METAL", "WATER");
        assertThat(rows()).isEqualTo(1);

        expectSaju(mvc.perform(GET(b, "/friends/lookup?publicId=" + publicId(a))), "$.saju", "METAL", "WATER");
        expectSaju(mvc.perform(GET(b, "/friends/search?nickname=alice")), "$[0].saju", "METAL", "WATER");
        mvc.perform(GET(a, "/friends/lookup?publicId=" + publicId(c))).andExpect(status().isOk()).andExpect(jsonPath("$.saju").value(nullValue()));
        mvc.perform(GET(a, "/friends/search?nickname=carol")).andExpect(jsonPath("$[0].saju").value(nullValue()));

        // 요청·수락 응답과 친구 목록
        mvc.perform(POST(b, "/friends/requests", Map.of("publicId", publicId(a)))).andExpect(status().isCreated())
                .andExpect(jsonPath("$.saju.dayElement").value("METAL"));
        expectSaju(mvc.perform(POST(b, "/friends/requests", Map.of("publicId", publicId(a)))), "$.saju", "METAL", "WATER");   // 이미 보낸 요청(200)
        mvc.perform(POST(a, "/friends/requests/" + publicId(b) + "/accept", Map.of())).andExpect(status().isOk())
                .andExpect(jsonPath("$.saju").value(nullValue()));
        expectSaju(mvc.perform(GET(b, "/friends")), "$.friends[0].saju", "METAL", "WATER");
        mvc.perform(GET(a, "/friends")).andExpect(jsonPath("$.friends[0].saju").value(nullValue()));

        mvc.perform(POST(c, "/friends/requests", Map.of("publicId", publicId(a)))).andExpect(status().isCreated());
        save(c, "EARTH", "WOOD").andExpect(status().isOk());
        expectSaju(mvc.perform(POST(a, "/friends/requests/" + publicId(c) + "/accept", Map.of())), "$.saju", "EARTH", "WOOD");
    }

    @Test
    void rejectsUnknownValuesAndIgnoresDates() throws Exception {
        long a = newUser("alice");
        for (Map<String, String> bad : java.util.List.of(
                Map.of("dayElement", "ICE", "lackingElement", "FIRE"),
                Map.of("dayElement", "WOOD", "lackingElement", "ICE"),
                Map.of("dayElement", "wood", "lackingElement", "FIRE"),
                Map.of("dayElement", "WOOD"),
                Map.of("lackingElement", "FIRE")))
            mvc.perform(PUT(a, "/me/saju", bad)).andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_SAJU"));
        mvc.perform(as(a, MockMvcRequestBuilders.put("/me/saju")).contentType(MediaType.APPLICATION_JSON))
                .andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_SAJU"));
        assertThat(rows()).isZero();

        mvc.perform(PUT(a, "/me/saju", Map.of("dayElement", "WOOD", "lackingElement", "FIRE", "birthDate", "1990-05-05")))
                .andExpect(status().isOk()).andExpect(jsonPath("$.saju.birthDate").doesNotExist()).andExpect(jsonPath("$.birthDate").doesNotExist());
        assertThat(dsl.fetch("select column_name from information_schema.columns where table_name = 'saju_result' order by ordinal_position")
                .getValues("column_name", String.class)).containsExactly("user_id", "day_element", "lacking_element", "updated_at");

        dsl.execute("delete from app_user where id = ?", a);   // 계정이 지워지면 함께 지운다
        assertThat(rows()).isZero();
    }

    @Test
    void closesAtKoreanMidnight() throws Exception {
        long a = newUser("alice"), b = newUser("bobby");
        clock.set("2027-02-28T14:59:59Z");   // 한국 시간 2월 28일 23:59:59
        save(a, "WOOD", "FIRE").andExpect(status().isOk());
        expectSaju(mvc.perform(GET(a, "/me/saju")), "$.saju", "WOOD", "FIRE");
        expectSaju(mvc.perform(GET(b, "/friends/lookup?publicId=" + publicId(a))), "$.saju", "WOOD", "FIRE");
        mvc.perform(POST(b, "/friends/requests", Map.of("publicId", publicId(a)))).andExpect(status().isCreated());
        mvc.perform(POST(a, "/friends/requests/" + publicId(b) + "/accept", Map.of())).andExpect(status().isOk());
        expectSaju(mvc.perform(GET(b, "/friends")), "$.friends[0].saju", "WOOD", "FIRE");

        clock.set("2027-02-28T15:00:00Z");   // 3월 1일 00:00
        save(a, "METAL", "WATER").andExpect(status().isGone()).andExpect(jsonPath("$.error").value("SAJU_CLOSED"));
        mvc.perform(GET(a, "/me/saju")).andExpect(status().isOk()).andExpect(jsonPath("$.saju").value(nullValue()));
        mvc.perform(GET(b, "/friends/lookup?publicId=" + publicId(a))).andExpect(status().isOk()).andExpect(jsonPath("$.saju").value(nullValue()));
        mvc.perform(GET(b, "/friends/search?nickname=alice")).andExpect(jsonPath("$[0].saju").value(nullValue()));
        mvc.perform(GET(b, "/friends")).andExpect(status().isOk()).andExpect(jsonPath("$.friends[0].publicId").value(publicId(a)))
                .andExpect(jsonPath("$.friends[0].saju").value(nullValue()));
    }

    @Test
    void requiresLogin() throws Exception {
        mvc.perform(MockMvcRequestBuilders.get("/me/saju")).andExpect(status().isUnauthorized());
        mvc.perform(MockMvcRequestBuilders.put("/me/saju").contentType(MediaType.APPLICATION_JSON)
                .content("{\"dayElement\":\"WOOD\",\"lackingElement\":\"FIRE\"}")).andExpect(status().isUnauthorized());
    }
}
