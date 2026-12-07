package kr.readingroom.app.village;

import java.util.List;
import kr.readingroom.app.common.UserIdFilter;
import kr.readingroom.app.village.dto.PlazaMessageRequest;
import kr.readingroom.app.village.dto.PlazaMessageResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.servlet.mvc.method.annotation.SseEmitter;

@RestController
@RequestMapping("/plaza")
public class PlazaController {
    private final PlazaService plaza;
    private final PlazaPresence presence;

    public PlazaController(PlazaService plaza, PlazaPresence presence) {
        this.plaza = plaza;
        this.presence = presence;
    }

    @GetMapping("/messages")
    public List<PlazaMessageResponse> list(@RequestParam(required = false) String since) {
        return plaza.list(since);
    }

    @PostMapping("/messages")
    @ResponseStatus(HttpStatus.CREATED)
    public PlazaMessageResponse send(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestBody PlazaMessageRequest body) {
        PlazaMessageResponse message = plaza.send(uid, body);   // 여기서 커밋이 끝난다
        presence.publish(message);
        return message;
    }

    /** 광장 접속 인원 (SSE, 결정 #91): 연결한 동안 접속으로 세고, 명단이 바뀔 때마다 presence 이벤트를 보낸다 */
    @GetMapping(value = "/presence", produces = MediaType.TEXT_EVENT_STREAM_VALUE)
    public SseEmitter presence(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestParam(name = "c", required = false) String c) {
        return presence.connect(uid, conn(c));
    }

    /** 광장을 떠날 때(다른 곳으로 가거나 탭을 닫을 때) 화면이 알린다. 연결이 끊긴 것을 서버가 알아챌 때까지 기다리지 않는다 */
    @PostMapping("/presence/leave")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void leave(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestParam(name = "c", required = false) String c) {
        presence.leave(uid, conn(c));
    }

    /** 연결 이름은 화면이 만든 무작위 글자(영문·숫자·-, 8~64자). 아니면 이름 없이 */
    private static String conn(String c) {
        return c != null && c.matches("[A-Za-z0-9-]{8,64}") ? c : null;
    }
}
