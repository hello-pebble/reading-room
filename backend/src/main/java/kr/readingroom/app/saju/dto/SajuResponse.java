package kr.readingroom.app.saju.dto;

/** 공개되는 사주방 결과: 일간 오행, 부족한 오행 */
public record SajuResponse(String dayElement, String lackingElement) {}
