package kr.readingroom.app.saju.dto;

/** PUT /me/saju: 일간 오행과 부족한 오행 코드만 받는다. 날짜·시간 항목은 없다. */
public record SajuRequest(String dayElement, String lackingElement) {}
