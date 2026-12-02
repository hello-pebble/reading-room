package kr.readingroom.app.push;

import org.jooq.Record;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.stereotype.Component;

/** 한 사용자의 모든 기기에 푸시 하나를 보낸다. 만료(GONE)된 구독은 지우고, 한 기기가 실패해도 나머지는 계속 보낸다. */
@Component
public class PushDispatcher {
    private static final Logger log = LoggerFactory.getLogger(PushDispatcher.class);
    private final SubscriptionRepository subscriptions;
    private final PushSender sender;

    public PushDispatcher(SubscriptionRepository subscriptions, PushSender sender) {
        this.subscriptions = subscriptions;
        this.sender = sender;
    }

    public void sendToUser(long userId, PushSender.Message msg) {
        for (Record sub : subscriptions.findByUser(userId)) {
            try {
                var to = new PushSender.Subscription(sub.get("id", Long.class), userId, sub.get("endpoint", String.class), sub.get("p256dh", String.class), sub.get("auth", String.class));
                if (sender.send(to, msg) == PushSender.Result.GONE) subscriptions.deleteById(to.id());   // 404·410이면 구독 삭제
            } catch (RuntimeException e) {
                log.warn("푸시 전송 실패 (user={}, type={}, ref={}): {}", userId, msg.type(), msg.refId(), e.toString());
            }
        }
    }
}
