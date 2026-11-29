package kr.readingroom.app.friend.dto;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;

/** 친구 한 명. since는 친구가 된(수락한) 시각이고 마을 집 순서의 기준이다. 내부 id는 없다(결정 #69). */
public record FriendResponse(String publicId, String nickname, JsonNode avatar, Instant since) {}
