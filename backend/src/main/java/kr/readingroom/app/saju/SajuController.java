package kr.readingroom.app.saju;

import kr.readingroom.app.common.UserIdFilter;
import kr.readingroom.app.saju.dto.MySajuResponse;
import kr.readingroom.app.saju.dto.SajuRequest;
import org.springframework.web.bind.annotation.*;

/** 사주방 내 결과 (결정 #151). 다른 사람의 결과는 친구·사람 조회 응답의 saju로 나간다. */
@RestController
public class SajuController {
    private final SajuService saju;

    public SajuController(SajuService saju) {
        this.saju = saju;
    }

    @GetMapping("/me/saju")
    public MySajuResponse mine(@RequestAttribute(UserIdFilter.ATTR) long uid) {
        return new MySajuResponse(saju.mine(uid));
    }

    @PutMapping("/me/saju")
    public MySajuResponse save(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestBody(required = false) SajuRequest body) {
        return new MySajuResponse(saju.save(uid, body));
    }
}
