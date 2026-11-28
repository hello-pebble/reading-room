package kr.readingroom.app.auth.dto;

import java.time.Instant;

/** 새로 만든 복구 코드(결정 #104). 원문은 이 응답에서만 볼 수 있다(서버에는 해시만 남는다). 만료는 없다. */
public record RecoveryCodeResponse(String code, Instant createdAt) {}
