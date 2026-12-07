package kr.readingroom.app.room;

import java.io.IOException;
import java.time.Duration;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Service;
import org.springframework.web.servlet.mvc.method.annotation.ResponseBodyEmitter;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

/**
 * 공유방 알림 (SSE, 결정 #143). "새 글(message)·참여자 변경(people)·방 닫힘(closed)"이라는 것만 그 방에 연결한 화면에 알린다.
 * 글과 명단은 화면이 기존 조회 API로 가져가므로 권한 확인이 거기서 다시 되고, 나간 사람의 연결에 내용이 새지 않는다.
 * ponytail: 서버 한 대의 메모리에 둔다. 서버를 여러 대로 늘리면 Redis pub/sub 같은 공용 통로로 옮긴다.
 */
@Service
public class RoomEvents {
    private static final long TIMEOUT_MS = Duration.ofMinutes(30).toMillis(); // 끝나면 화면이 다시 연결한다
    private final Map<SseEmitter, Long> rooms = new ConcurrentHashMap<>(); // 연결 → 방 번호

    /** 참여 확인은 부르는 쪽에서 한다. ready를 받은 화면은 그때 글과 명단을 가져온다 */
    public synchronized SseEmitter connect(long roomId) {
        SseEmitter e = new SseEmitter(TIMEOUT_MS);
        e.onCompletion(() -> rooms.remove(e));
        e.onTimeout(() -> rooms.remove(e));
        e.onError(x -> rooms.remove(e));
        rooms.put(e, roomId);
        send(e, event("ready", roomId));
        return e;
    }

    /** 저장(커밋)이 끝난 뒤에 부른다 */
    public synchronized void publish(long roomId, String name) {
        var data = event(name, roomId);
        List.copyOf(rooms.entrySet()).stream().filter(c -> c.getValue() == roomId).forEach(c -> send(c.getKey(), data));
    }

    /** 끊긴 연결을 치우고, 프록시가 조용한 연결을 끊지 않게 한다 */
    @Scheduled(fixedDelayString = "PT10S", initialDelayString = "PT10S")
    public synchronized void heartbeat() {
        var ping = SseEmitter.event().comment("ping").build();
        List.copyOf(rooms.keySet()).forEach(e -> send(e, ping));
    }

    private static Set<ResponseBodyEmitter.DataWithMediaType> event(String name, long roomId) {
        return SseEmitter.event().name(name).data(roomId).build();
    }

    private void send(SseEmitter e, Set<ResponseBodyEmitter.DataWithMediaType> data) {
        try {
            e.send(data);
        } catch (IOException | IllegalStateException x) {
            rooms.remove(e);
        }
    }
}
