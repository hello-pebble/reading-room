package kr.readingroom.app.neighbor.dto;

/** 추천에 복사해 두는 책 정보. 평점·진행률은 담지 않고, 메모·한줄평은 보낸 사람이 고른 문구(message) 하나만 담는다. */
public record RecommendedBook(String isbn, String title, String author, String coverUrl, String message) {}
