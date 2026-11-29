package kr.readingroom.app.friend.dto;

import com.fasterxml.jackson.databind.JsonNode;

/** 번호로 찾은 사람과 나와의 관계: NONE·FRIEND·SENT(내가 보냄)·RECEIVED(상대가 보냄) */
public record PersonResponse(String publicId, String nickname, JsonNode avatar, String relation) {}
