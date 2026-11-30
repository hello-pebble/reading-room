package kr.readingroom.app.friend;

import java.util.List;
import kr.readingroom.app.common.UserIdFilter;
import kr.readingroom.app.friend.dto.FriendRequestBody;
import kr.readingroom.app.friend.dto.FriendResponse;
import kr.readingroom.app.friend.dto.FriendsResponse;
import kr.readingroom.app.friend.dto.PersonResponse;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.*;

/** 친구 목록·요청 (결정 #107). 요청도 상대의 공개 번호로 가리킨다(두 사람 사이 관계는 하나). */
@RestController
public class FriendController {
    private final FriendService friends;

    public FriendController(FriendService friends) {
        this.friends = friends;
    }

    @GetMapping("/friends")
    public FriendsResponse list(@RequestAttribute(UserIdFilter.ATTR) long uid) {
        return friends.list(uid);
    }

    /** 닉네임으로 찾기 (결정 #115). 많아야 10명 */
    @GetMapping("/friends/search")
    public List<PersonResponse> search(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestParam(required = false) String nickname) {
        return friends.search(uid, nickname);
    }

    @GetMapping("/friends/lookup")
    public PersonResponse lookup(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestParam(required = false) String publicId,
                                 @RequestParam(required = false) String code) {
        return friends.lookup(uid, publicId, code);
    }

    /** 새 요청 201, 이미 보낸 대기 요청이면 200(같은 답) */
    @PostMapping("/friends/requests")
    public ResponseEntity<PersonResponse> request(@RequestAttribute(UserIdFilter.ATTR) long uid, @RequestBody(required = false) FriendRequestBody body) {
        FriendService.Sent s = friends.request(uid, body == null ? null : body.publicId());
        return ResponseEntity.status(s.created() ? HttpStatus.CREATED : HttpStatus.OK).body(s.person());
    }

    @PostMapping("/friends/requests/{publicId}/accept")
    public FriendResponse accept(@RequestAttribute(UserIdFilter.ATTR) long uid, @PathVariable String publicId) {
        return friends.accept(uid, publicId);
    }

    @PostMapping("/friends/requests/{publicId}/reject")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void reject(@RequestAttribute(UserIdFilter.ATTR) long uid, @PathVariable String publicId) {
        friends.reject(uid, publicId);
    }

    @DeleteMapping("/friends/requests/{publicId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void cancel(@RequestAttribute(UserIdFilter.ATTR) long uid, @PathVariable String publicId) {
        friends.cancel(uid, publicId);
    }

    @DeleteMapping("/friends/{publicId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@RequestAttribute(UserIdFilter.ATTR) long uid, @PathVariable String publicId) {
        friends.delete(uid, publicId);
    }
}
