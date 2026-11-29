package kr.readingroom.app.neighbor.dto;

/** [나중에 읽을 책에 담기] 결과: 이어진 내 책과, 이번에 나중에 읽을 책을 새로 만들었는지 (결정 #108) */
public record ShelveResponse(long bookId, boolean created) {}
