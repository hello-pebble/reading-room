package kr.readingroom.app.saju.dto;

/** GET·PUT /me/saju. 아직 없거나 기간이 끝났으면 saju는 null */
public record MySajuResponse(SajuResponse saju) {}
