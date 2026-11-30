package kr.readingroom.app.book.dto;

import java.time.Instant;

/** readMinutes·readCount: 이 책에 끝난 독서 기록(스탠드·직접 기록, DONE)의 분 합과 횟수. 기록 하나의 분은 세션 응답과 같이 내림 */
public record BookResponse(long id, String isbn, String title, String author, String coverUrl, Integer totalPages, int currentPage, Integer percent, String status, Short rating, String oneLineReview, Instant startedAt, Instant finishedAt, int readMinutes, int readCount) {}
