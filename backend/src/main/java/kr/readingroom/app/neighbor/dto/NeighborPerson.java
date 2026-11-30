package kr.readingroom.app.neighbor.dto;

import com.fasterxml.jackson.databind.JsonNode;

/** 무작위 이웃 한 명: 공개 번호로만 가리키고 내부 id는 내보내지 않는다 (결정 #69·#113) */
public record NeighborPerson(String publicId, String nickname, JsonNode avatar) {}
