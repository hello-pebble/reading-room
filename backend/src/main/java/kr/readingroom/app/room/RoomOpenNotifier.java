package kr.readingroom.app.room;

import java.util.List;
import kr.readingroom.app.push.PushDispatcher;
import kr.readingroom.app.push.PushSender;
import org.springframework.stereotype.Service;

/**
 * 공유방 개방 푸시. 대상 선점은 RoomOpenService(트랜잭션)가 하고, 전송은 트랜잭션 밖에서 한다(네트워크 호출이 DB 연결을 붙잡지 않게).
 * 선점이 먼저라 전송이 실패해도 다시 보내지 않는다: 중복보다 누락을 택한다.
 */
@Service
public class RoomOpenNotifier {
    private final RoomOpenService openings;
    private final PushDispatcher dispatcher;

    public RoomOpenNotifier(RoomOpenService openings, PushDispatcher dispatcher) {
        this.openings = openings;
        this.dispatcher = dispatcher;
    }

    public List<RoomOpenService.OpenTarget> run() {
        var targets = openings.dispatchDue();
        for (var t : targets)
            dispatcher.sendToUser(t.userId(), new PushSender.Message("ROOM_OPEN", "이야기방이 열렸어요", t.title(), "WINDOW", t.roomId()));
        return targets;
    }
}
