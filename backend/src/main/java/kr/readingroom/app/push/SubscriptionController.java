package kr.readingroom.app.push;

import java.util.Map;
import kr.readingroom.app.common.ApiException;
import kr.readingroom.app.push.dto.*;
import kr.readingroom.app.common.UserIdFilter;
import org.springframework.http.HttpStatus;
import org.springframework.web.bind.annotation.*;

@RestController
public class SubscriptionController {
    private final SubscriptionService subs;
    private final PushProperties props;

    public SubscriptionController(SubscriptionService subs, PushProperties props) {
        this.subs = subs;
        this.props = props;
    }

    /** 화면이 푸시를 구독할 때 쓰는 VAPID 공개키(개인키는 내보내지 않는다). 키가 없으면 503 */
    @GetMapping("/me/push-key")
    public Map<String, String> key() {
        if (!props.configured()) throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "PUSH_NOT_CONFIGURED", "알림 서버 설정이 아직 없어요");
        return Map.of("publicKey", props.publicKey());
    }

    @PostMapping("/me/push-subscription")
    public SubscriptionResponse save(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestBody SubscriptionRequest body,
                                    @RequestHeader(value = "User-Agent", required = false) String ua) {
        return subs.save(uid, body, ua);
    }

    /** endpoint는 쿼리(?endpoint=) 또는 본문({endpoint})으로 받는다. */
    @DeleteMapping("/me/push-subscription")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestParam(required = false) String endpoint,
                       @RequestBody(required = false) DeleteSubscriptionRequest body) {
        String e = endpoint != null ? endpoint : body != null ? body.endpoint() : null;
        subs.delete(uid, e);
    }
}
