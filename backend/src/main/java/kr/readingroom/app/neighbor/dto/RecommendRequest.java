package kr.readingroom.app.neighbor.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.databind.JsonNode;
import kr.readingroom.app.common.RequestJson;

/** bookId는 정수가 아니면 서비스가 400으로 거른다. letter·letterPage는 책갈피 편지(결정 #108, 둘 다 있거나 둘 다 없어야 한다). */
public record RecommendRequest(JsonNode bookId, JsonNode letter, JsonNode letterPage) {
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static RecommendRequest fromJson(JsonNode b) {
        return new RecommendRequest(RequestJson.field(b, "bookId"), RequestJson.field(b, "letter"), RequestJson.field(b, "letterPage"));
    }
}
