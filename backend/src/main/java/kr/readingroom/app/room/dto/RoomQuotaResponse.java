package kr.readingroom.app.room.dto;

/** 모닥불 개설 한도: 오늘(한국 날짜) 피운 횟수(취소한 방 포함)와 지금 열려 있거나 예정인 내 방 수 */
public record RoomQuotaResponse(int madeToday, int maxPerDay, int live, int maxLive) {}
