package kr.readingroom.app.push;

import static org.assertj.core.api.Assertions.assertThat;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpServer;
import java.net.InetSocketAddress;
import java.security.KeyPair;
import java.security.KeyPairGenerator;
import java.security.SecureRandom;
import java.security.Security;
import java.security.spec.ECGenParameterSpec;
import java.util.Base64;
import java.util.concurrent.atomic.AtomicInteger;
import org.bouncycastle.jce.interfaces.ECPrivateKey;
import org.bouncycastle.jce.interfaces.ECPublicKey;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.bouncycastle.util.BigIntegers;
import org.junit.jupiter.api.Test;

/** 웹 푸시 전송. 암호화·VAPID 서명은 라이브러리가 하고, 여기서는 상태 번역·본문·키 없을 때·실제 HTTP 왕복을 본다. */
class WebPushSenderTest {
    static final PushSender.Message MSG = new PushSender.Message("ROOM_OPEN", "이야기방이 열렸어요", "데미안", "WINDOW", 7);

    static String b64(byte[] b) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(b);
    }

    /** 새 P-256 키 쌍: [공개키(비압축 65바이트), 개인키(32바이트)]를 base64url로 */
    static String[] newKeys() throws Exception {
        Security.addProvider(new BouncyCastleProvider());
        KeyPairGenerator g = KeyPairGenerator.getInstance("ECDH", "BC");
        g.initialize(new ECGenParameterSpec("secp256r1"));
        KeyPair kp = g.generateKeyPair();
        return new String[] {
            b64(((ECPublicKey) kp.getPublic()).getQ().getEncoded(false)),
            b64(BigIntegers.asUnsignedByteArray(32, ((ECPrivateKey) kp.getPrivate()).getD()))};
    }

    @Test
    void statusIsTranslatedLikeThePushServiceMeansIt() {
        for (int ok : new int[] {200, 201, 202}) assertThat(WebPushSender.result(ok)).isEqualTo(PushSender.Result.SENT);
        for (int gone : new int[] {404, 410}) assertThat(WebPushSender.result(gone)).isEqualTo(PushSender.Result.GONE);
        for (int bad : new int[] {400, 401, 413, 429, 500, 503}) assertThat(WebPushSender.result(bad)).isEqualTo(PushSender.Result.FAILED);
    }

    @Test
    void payloadCarriesWhatTheServiceWorkerNeeds() throws Exception {
        JsonNode j = new ObjectMapper().readTree(WebPushSender.payload(MSG));
        assertThat(j.get("title").asText()).isEqualTo("이야기방이 열렸어요");
        assertThat(j.get("body").asText()).isEqualTo("데미안");
        assertThat(j.get("screen").asText()).isEqualTo("WINDOW");
        assertThat(j.get("type").asText()).isEqualTo("ROOM_OPEN");
        assertThat(j.get("refId").asLong()).isEqualTo(7);
    }

    @Test
    void withoutKeysItOnlyLogsAndNeverTouchesTheNetwork() {
        var sender = new WebPushSender(new PushProperties("", "", ""));
        var to = new PushSender.Subscription(1, 2, "https://push.invalid/never", "p", "a");
        assertThat(sender.send(to, MSG)).isEqualTo(PushSender.Result.SENT);
    }

    @Test
    void brokenKeysFailInsteadOfCrashingTheBatch() {
        var sender = new WebPushSender(new PushProperties("not-a-key", "not-a-key", "mailto:ops@example.com"));
        var to = new PushSender.Subscription(1, 2, "https://push.invalid/x", "also-bad", "bad");
        assertThat(sender.send(to, MSG)).isEqualTo(PushSender.Result.FAILED);
    }

    @Test
    void realRoundTripSignsAndEncryptsAndMapsTheAnswer() throws Exception {
        String[] vapid = newKeys(), device = newKeys();
        byte[] auth = new byte[16];
        new SecureRandom().nextBytes(auth);
        AtomicInteger answer = new AtomicInteger(201);
        AtomicInteger bodyBytes = new AtomicInteger();
        StringBuilder authHeader = new StringBuilder();
        HttpServer server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.createContext("/push", ex -> {
            bodyBytes.set(ex.getRequestBody().readAllBytes().length);
            authHeader.setLength(0);
            authHeader.append(ex.getRequestHeaders().getFirst("Authorization"));
            ex.sendResponseHeaders(answer.get(), -1);
            ex.close();
        });
        server.start();
        try {
            var sender = new WebPushSender(new PushProperties(vapid[0], vapid[1], "mailto:ops@example.com"));
            var to = new PushSender.Subscription(1, 2, "http://127.0.0.1:" + server.getAddress().getPort() + "/push", device[0], b64(auth));
            assertThat(sender.send(to, MSG)).isEqualTo(PushSender.Result.SENT);
            assertThat(bodyBytes.get()).isGreaterThan(MSG.title().length());       // 암호화된 본문이 갔다
            assertThat(authHeader.toString()).startsWith("vapid ");                  // VAPID 서명이 붙었다
            answer.set(410);
            assertThat(sender.send(to, MSG)).isEqualTo(PushSender.Result.GONE);
            answer.set(500);
            assertThat(sender.send(to, MSG)).isEqualTo(PushSender.Result.FAILED);
        } finally {
            server.stop(0);
        }
    }
}
