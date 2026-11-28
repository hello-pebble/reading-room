package kr.readingroom.app.backup.dto;

import java.time.Instant;
import java.util.List;

/** 미리보기·복원 결과: 백업 날짜와 개수, 담기지 않는 항목 */
public record BackupSummary(Instant exportedAt, int books, int notes, int records, int campStays, int monthlyGoals, List<String> excluded) {}
