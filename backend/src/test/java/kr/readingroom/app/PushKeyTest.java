package kr.readingroom.app;

import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import org.junit.jupiter.api.Test;
import org.springframework.test.context.TestPropertySource;

/** 화면이 푸시를 구독할 때 쓰는 VAPID 공개키. 키는 환경변수로만 오고, 로그인한 사용자에게만 공개키를 준다. */
@TestPropertySource(properties = {"app.push.vapid.public-key=PUBLIC-KEY-FOR-TEST", "app.push.vapid.private-key=PRIVATE-KEY-FOR-TEST"})
class PushKeyTest extends ApiTestBase {
    @Test
    void servesOnlyThePublicKeyToLoggedInUsers() throws Exception {
        long u = newUser("alice");
        mvc.perform(get("/me/push-key")).andExpect(status().isUnauthorized());
        mvc.perform(GET(u, "/me/push-key")).andExpect(status().isOk())
                .andExpect(jsonPath("$.publicKey").value("PUBLIC-KEY-FOR-TEST"))
                .andExpect(jsonPath("$.privateKey").doesNotExist());
    }
}
