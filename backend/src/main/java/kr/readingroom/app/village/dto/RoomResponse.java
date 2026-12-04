package kr.readingroom.app.village.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;

/** 마을 게시판의 방 한 줄. 상태는 시각으로 계산한 값이고, 초대 코드는 개설자에게만 내려간다(공개 방 PUBLIC은 누구에게나, 결정 #101). alarm은 내가 예정 방의 개방 알림을 켰는지, unread는 참여 중이고 마지막으로 읽은 뒤 다른 사람의 새 글이 있으면 true(새 글 별).
 *  bookTitle은 같은 책 방의 책 제목(방 이름과 따로), imported는 내가 이 방을 내 서재로 가져왔는지,
 *  hasMessages는 방에 대화가 한 건이라도 있는지(보관 동의 전에도 알 수 있어야 대화 0건인 끝난 방에서 가져오기를 숨길 수 있다). */
public record RoomResponse(long id, String kind, String title, String isbn, String status,
                           Instant openAt, Instant closeAt, Instant closedAt, Instant deleteAt,
                           int participants, int maxParticipants, boolean mine, boolean joined, boolean agreed, boolean unread, boolean alarm,
                           String ownerNickname, String visibility, String inviteCode,
                           @JsonInclude(JsonInclude.Include.NON_NULL) String bookTitle, boolean imported, boolean hasMessages) {}
