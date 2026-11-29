package kr.readingroom.app.friend.dto;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;

/** 받은·보낸 대기 요청 한 줄. 요청은 상대의 공개 번호로 가리킨다(두 사람 사이 관계는 하나뿐이다). */
public record FriendRequestView(String publicId, String nickname, JsonNode avatar, Instant requestedAt) {}
