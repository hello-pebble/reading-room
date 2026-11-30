package kr.readingroom.app.neighbor.dto;

import com.fasterxml.jackson.annotation.JsonInclude;
import java.time.Instant;

/** 이웃집 책장에 보이는 집 주인의 읽은(완독한) 책. 책 번호·한줄평·별점은 내보내지 않는다 (결정 #115) */
@JsonInclude(JsonInclude.Include.NON_NULL)
public record ShelfBook(String title, String author, String coverUrl, String isbn, Instant finishedAt) {}
