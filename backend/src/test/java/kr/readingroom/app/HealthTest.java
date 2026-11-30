package kr.readingroom.app;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.Test;

class HealthTest extends ApiTestBase {
    @Test
    void healthIsOk() throws Exception {
        mvc.perform(get("/health")).andExpect(status().isOk()).andExpect(jsonPath("$.status").value("ok"));
    }

    @Test
    void healthShowsTheRunningVersion() throws Exception {
        // 이미지를 만들 때 APP_VERSION(git 태그)을 넣는다(결정 #108). 테스트·로컬 실행에는 없으니 dev
        mvc.perform(get("/health")).andExpect(jsonPath("$.version").value("dev"));
    }

    @Test
    void flywayAppliedV1() {
        Integer v = dsl.fetchOne("select count(*) from flyway_schema_history where version = '1' and success").into(Integer.class);
        assertThat(v).isEqualTo(1);
    }
}
