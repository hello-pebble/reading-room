package kr.readingroom.app.book.dto;

import com.fasterxml.jackson.annotation.JsonCreator;
import com.fasterxml.jackson.databind.JsonNode;
import kr.readingroom.app.common.RequestJson;

/** laterBookId: 책장의 [소파에 올리기]로 내 "나중에 읽을 책"을 같은 책(id)으로 읽는 중으로 바꿀 때 (결정 #108) */
public record CreateBookRequest(String title, String author, String isbn, String coverUrl, JsonNode totalPages, JsonNode currentPage, JsonNode laterBookId) {
    @JsonCreator(mode = JsonCreator.Mode.DELEGATING)
    public static CreateBookRequest fromJson(JsonNode b) {
        return new CreateBookRequest(RequestJson.text(b, "title"), RequestJson.text(b, "author"), RequestJson.text(b, "isbn"), RequestJson.text(b, "coverUrl"),
                RequestJson.field(b, "totalPages"), RequestJson.field(b, "currentPage"), RequestJson.field(b, "laterBookId"));
    }
}
