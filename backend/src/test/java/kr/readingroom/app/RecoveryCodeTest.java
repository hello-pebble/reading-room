package kr.readingroom.app;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.*;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Duration;
import java.util.HashMap;
import java.util.Map;
import org.junit.jupiter.api.Test;
import org.springframework.http.MediaType;
import org.springframework.test.web.servlet.ResultActions;

/**
 * 계정 복구 코드(결정 #104): 로그인한 기기가 26자리 코드를 만들어 보관하고, 기기를 잃어도 그 코드로 기존 계정에 다시 들어온다.
 * 만료 없이 여러 번 쓰고, 새로 만들면 이전 코드는 못 쓴다. 코드 원문은 저장하지 않고 SHA-256만 둔다. 입력은 IP당 10분 10번(켜 둠).
 * 시도 제한은 테스트 사이에 이어지므로(같은 서비스 객체) 테스트마다 다른 IP를 쓴다.
 */
class RecoveryCodeTest extends ApiTestBase {
    static final String OLD_KEY = "k3Jx9QbT1mZp0VwL8sNd2RfHyU6aCeG4tYoXiBq5MnA";
    static final String NEW_KEY = "Zr7WcP2dFgH9jKlM3nBvXqS5tYuI1oAe8LkDxQ0mNbV";
    static final String CODE_FORMAT = "[A-HJ-NP-Z2-9]{26}"; // I O 0 1 제외

    JsonNode guest(String key) throws Exception {
        Map<String, Object> b = new HashMap<>();
        b.put("deviceKey", key);
        return body(mvc.perform(post("/auth/guest").with(r -> { r.setRemoteAddr("10.0.0.1"); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b))).andExpect(status().isOk()).andReturn());
    }

    String issued(String token) throws Exception {
        return body(mvc.perform(post("/me/recovery-code").header("Authorization", "Bearer " + token)).andExpect(status().isOk()).andReturn())
                .get("code").asText();
    }

    ResultActions redeem(String code, String key, String ip) throws Exception {
        Map<String, Object> b = new HashMap<>();
        b.put("code", code);
        b.put("deviceKey", key);
        return mvc.perform(post("/auth/recovery").with(r -> { r.setRemoteAddr(ip); return r; })
                .contentType(MediaType.APPLICATION_JSON).content(json.writeValueAsString(b)));
    }

    @Test
    void issuingNeedsALoginStoresOnlyTheHashAndShowsTheDateOnMe() throws Exception {
        mvc.perform(post("/me/recovery-code")).andExpect(status().isUnauthorized());
        String token = guest(OLD_KEY).get("token").asText();
        mvc.perform(get("/me").header("Authorization", "Bearer " + token)).andExpect(jsonPath("$.recoveryCodeAt").doesNotExist());

        JsonNode r = body(mvc.perform(post("/me/recovery-code").header("Authorization", "Bearer " + token)).andExpect(status().isOk()).andReturn());
        assertThat(r.get("code").asText()).matches(CODE_FORMAT);
        assertThat(r.get("createdAt").asText()).isEqualTo(clock.instant().toString());
        assertThat(dsl.fetchOne("select code_hash from recovery_code").get(0, String.class)).matches("[0-9a-f]{64}");
        mvc.perform(get("/me").header("Authorization", "Bearer " + token)).andExpect(jsonPath("$.recoveryCodeAt").value(clock.instant().toString()));
    }

    @Test
    void aLostDeviceIsReplacedAndTheCodeKeepsWorkingWithoutExpiry() throws Exception {
        JsonNode old = guest(OLD_KEY);
        String code = issued(old.get("token").asText());
        clock.advance(Duration.ofDays(400));                                   // 만료가 없다

        JsonNode back = body(redeem(code, NEW_KEY, "10.1.0.1").andExpect(status().isOk()).andReturn());
        assertThat(back.get("user").get("publicId").asText()).isEqualTo(old.get("user").get("publicId").asText());
        assertThat(guest(NEW_KEY).get("user").get("publicId").asText()).isEqualTo(old.get("user").get("publicId").asText()); // 다음부터는 자동 로그인

        String third = "Third-device-key-" + "x".repeat(30);
        redeem(code, third, "10.1.0.1").andExpect(status().isOk());              // 같은 코드를 다시 쓴다
        assertThat(dsl.fetchCount(dsl.selectFrom("recovery_code"))).isEqualTo(1);
    }

    @Test
    void friendsComeBackWithTheRecoveredAccount() throws Exception {
        JsonNode old = guest(OLD_KEY);
        long me = old.get("user").get("id").asLong(), friend = newUser("bobby");
        dsl.execute("insert into friendship(user_lo, user_hi, requester, status, requested_at, accepted_at) values (?, ?, ?, 'ACCEPTED', now(), now())",
                Math.min(me, friend), Math.max(me, friend), friend);
        String code = issued(old.get("token").asText());
        String token = body(redeem(code, NEW_KEY, "10.9.0.1").andExpect(status().isOk()).andReturn()).get("token").asText();
        mvc.perform(get("/friends").header("Authorization", "Bearer " + token)).andExpect(status().isOk())
                .andExpect(jsonPath("$.friends[0].publicId").value(publicId(friend))).andExpect(jsonPath("$.friends.length()").value(1)); // 결정 #107: 서버의 관계라 그대로 돌아온다
    }

    @Test
    void aNewCodeReplacesTheOldOne() throws Exception {
        String token = guest(OLD_KEY).get("token").asText();
        String first = issued(token), second = issued(token);
        assertThat(second).isNotEqualTo(first);
        redeem(first, NEW_KEY, "10.2.0.1").andExpect(status().isNotFound()).andExpect(jsonPath("$.error").value("INVALID_CODE"));
        redeem(second, NEW_KEY, "10.2.0.1").andExpect(status().isOk());
    }

    @Test
    void theCodeIgnoresCaseSpacesHyphensAndLineBreaksButAMalformedOneIsRejected() throws Exception {
        String code = issued(guest(OLD_KEY).get("token").asText());
        String typed = "\n " + (code.substring(0, 4) + "-" + code.substring(4, 8) + " " + code.substring(8)).toLowerCase() + "\r\n";
        redeem(typed, NEW_KEY, "10.3.0.1").andExpect(status().isOk());
        for (String bad : new String[] {null, "", "ABCDEFGH", code + "A", code.substring(1) + "O", code.substring(1) + "!"})
            redeem(bad, NEW_KEY, "10.3.0.2").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_CODE"));
        redeem(code, "short", "10.3.0.2").andExpect(status().isBadRequest()).andExpect(jsonPath("$.error").value("BAD_DEVICE_KEY"));
        redeem("A".repeat(26), NEW_KEY, "10.3.0.2").andExpect(status().isNotFound())
                .andExpect(jsonPath("$.message").value("코드를 확인해 주세요. 새로 만든 코드가 있다면 가장 최근 코드를 입력해 주세요."));
    }

    @Test
    void redeemingNeedsNoTokenEvenWhenAStaleOneIsSent() throws Exception {
        String code = issued(guest(OLD_KEY).get("token").asText());
        mvc.perform(post("/auth/recovery").header("Authorization", "Bearer 만료된토큰").with(r -> { r.setRemoteAddr("10.4.0.1"); return r; })
                .contentType(MediaType.APPLICATION_JSON).content("{\"code\":\"" + code + "\",\"deviceKey\":\"" + NEW_KEY + "\"}"))
                .andExpect(status().isOk());
    }

    /** 코드 맞추기를 막는다: IP당 10분에 10번까지(맞든 틀리든 센다). 이전 코드와 달리 켜 둔다 */
    @Test
    void attemptsPerIpAreLimited() throws Exception {
        String wrong = "B".repeat(26);
        for (int i = 0; i < 10; i++) redeem(wrong, NEW_KEY, "10.5.0.1").andExpect(status().isNotFound());
        redeem(wrong, NEW_KEY, "10.5.0.1").andExpect(status().isTooManyRequests()).andExpect(jsonPath("$.error").value("TOO_MANY_ATTEMPTS"));
        redeem(wrong, NEW_KEY, "10.5.0.2").andExpect(status().isNotFound());   // 다른 IP는 따로 센다
        clock.advance(Duration.ofMinutes(10).plusSeconds(1));
        redeem(wrong, NEW_KEY, "10.5.0.1").andExpect(status().isNotFound());   // 시간이 지나면 다시 시도할 수 있다
    }
}
