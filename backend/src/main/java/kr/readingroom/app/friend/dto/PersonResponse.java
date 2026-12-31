package kr.readingroom.app.friend.dto;

import com.fasterxml.jackson.databind.JsonNode;
import kr.readingroom.app.saju.dto.SajuResponse;

/** 번호로 찾은 사람과 나와의 관계: NONE·FRIEND·SENT(내가 보냄)·RECEIVED(상대가 보냄). saju는 공개된 사주방 결과(없으면 null) */
public record PersonResponse(String publicId, String nickname, JsonNode avatar, String relation, SajuResponse saju) {}
