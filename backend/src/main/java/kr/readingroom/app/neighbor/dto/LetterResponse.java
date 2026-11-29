package kr.readingroom.app.neighbor.dto;

/**
 * 내 책에 이어진 책갈피 편지 (결정 #108). page는 내 책 기준으로 환산(올림)한 열리는 쪽, sentPage는 보낸 사람이 정한 쪽.
 * content는 열렸을 때만 내려간다. 보낸 사람에게는 열림 여부를 주는 응답이 없다.
 */
public record LetterResponse(long id, long bookId, String fromNickname, int page, int sentPage, boolean opened, boolean read, String content) {}
