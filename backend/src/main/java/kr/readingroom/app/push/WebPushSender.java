package kr.readingroom.app.push;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.nio.charset.StandardCharsets;
import java.security.Security;
import java.util.Map;
import nl.martijndwars.webpush.Encoding;
import nl.martijndwars.webpush.Notification;
import nl.martijndwars.webpush.PushService;
import org.bouncycastle.jce.provider.BouncyCastleProvider;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/**
 * 웹 푸시 실발송 (VAPID). 키는 환경변수(VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT)로만 받고 코드·로그에 값을 찍지 않는다.
 * 키가 없으면(개발·시험) 보내지 않고 로그만 남긴다. 암호화·서명은 web-push 라이브러리가 한다.
 * 푸시 서비스가 404·410이면 구독이 끝난 것이라 GONE(구독 삭제), 그 밖의 실패는 FAILED(구독은 둔다).
 */
@Component
public class WebPushSender implements PushSender {
    private static final Logger log = LoggerFactory.getLogger(WebPushSender.class);
    private static final ObjectMapper JSON = new ObjectMapper();

    private final PushProperties props;
    private PushService service;   // 처음 보낼 때 만든다(키가 잘못돼도 서버는 뜬다)

    public WebPushSender(PushProperties props) {
        this.props = props;
    }

    @Override
    public Result send(Subscription to, Message m) {
        if (!props.configured()) {
            log.info("[푸시 대신 로그] user={} type={} title='{}' body='{}' screen={} (VAPID 키 없음)", to.userId(), m.type(), m.title(), m.body(), m.screen());
            return Result.SENT;
        }
        try {
            var res = service().send(new Notification(to.endpoint(), to.p256dh(), to.auth(), payload(m).getBytes(StandardCharsets.UTF_8)), Encoding.AES128GCM);   // RFC 8291 (옛 aesgcm은 쓰지 않는다)
            Result r = result(res.getStatusLine().getStatusCode());
            if (r == Result.FAILED) log.warn("푸시 서비스가 거절했어요 (user={}, type={}, status={})", to.userId(), m.type(), res.getStatusLine().getStatusCode());
            return r;
        } catch (Exception e) {   // 키·구독 형식 오류와 네트워크 오류는 이 기기만 실패로 두고 배치는 계속 돈다
            log.warn("푸시 전송 실패 (user={}, type={}): {}", to.userId(), m.type(), e.toString());
            return Result.FAILED;
        }
    }

    private synchronized PushService service() throws Exception {
        if (service == null) {
            Security.addProvider(new BouncyCastleProvider());
            service = new PushService(props.publicKey(), props.privateKey(), props.subject());
        }
        return service;
    }

    static Result result(int status) {
        if (status >= 200 && status < 300) return Result.SENT;
        return status == 404 || status == 410 ? Result.GONE : Result.FAILED;
    }

    /** 서비스 워커가 알림을 띄우고 누르면 screen 화면을 열 때 쓰는 본문 */
    static String payload(Message m) {
        try {
            return JSON.writeValueAsString(Map.of("type", m.type(), "title", m.title(), "body", m.body(), "screen", m.screen(), "refId", m.refId()));
        } catch (JsonProcessingException e) {
            throw new IllegalStateException(e);   // 문자열·숫자만이라 일어나지 않는다
        }
    }
}
