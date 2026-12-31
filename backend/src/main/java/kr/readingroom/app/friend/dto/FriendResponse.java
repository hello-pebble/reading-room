package kr.readingroom.app.friend.dto;

import com.fasterxml.jackson.databind.JsonNode;
import java.time.Instant;
import kr.readingroom.app.saju.dto.SajuResponse;

/** 친구 한 명. since는 친구가 된(수락한) 시각이고 마을 집 순서의 기준이다. 내부 id는 없다(결정 #69). saju는 공개된 사주방 결과(없으면 null). */
public record FriendResponse(String publicId, String nickname, JsonNode avatar, Instant since, SajuResponse saju) {}
