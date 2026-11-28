# 내 책장 JSON 백업·복원 구현 계획

작성일: 2026-11-28. 가계획: [2026-11-27-bookshelf-backup-plan.md](2026-11-27-bookshelf-backup-plan.md). 계정 복구(결정 #104)는 끝났다.

원칙(ponytail): 가계획의 동작·안전장치는 지키고, 같은 결과를 내는 더 작은 구조를 고른다. 아래 "가계획과 달라진 점"이 그 목록이다.

## 가계획과 달라진 점

| 가계획 | 구현 | 이유 |
|---|---|---|
| 책·메모·기록에 파일 안 식별자를 붙이고 서로 참조 | 메모·독서 기록을 **책 안에 중첩** (`books[].notes[]`, `books[].records[]`) | 참조가 없으니 "누락 참조" 오류 종류 자체가 사라진다. 가져올 때 새 책 id 아래에 그대로 넣는다 |
| `monthlyGoals`와 `goalChanges` 따로 | `monthlyGoals[] {month, goal, changes, updatedAt}` | 서버 `monthly_goal.changes`가 이미 그 달의 변경 이력 jsonb다 |
| 복원 이력 테이블을 새 Flyway로 추가 | 기존 `idempotency_key` 테이블 재사용 (key=`backup:<backupId>`, body=`{hash, 결과}`) | 같은 일을 하는 표가 이미 있다. 마이그레이션 없음 |
| 배열 건수·중첩 깊이 따로 제한 | 요청 크기 10MiB 한도 + Jackson 기본 깊이 제한 | 크기 한도가 건수를 묶는다. 내보내기도 같은 10MiB를 넘으면 413으로 알린다(양쪽 한도 일치) |
| `sourceMode`, `timezone` 필드 | `timezone`만 둔다 | 프로토타입 백업은 이번 범위가 아니다(가계획대로 서버 모드만). 형식은 `format`+`version`으로 가린다 |
| 다운로드 전 진행 중 모닥불 시간 확정 안내 | 켜진 스탠드만 막고, 모닥불 진행 중 시간은 "담기지 않아요" 문구 | 계정 창은 모닥불 장면 밖에서 연다. 서버는 닫힌 구간만 내보낸다 |

## JSON v1

```json
{
  "format": "reading-room-backup", "version": 1,
  "backupId": "uuid", "exportedAt": "UTC ISO", "timezone": "Asia/Seoul",
  "books": [{
    "isbn": null, "title": "…", "author": null, "coverUrl": null,
    "totalPages": 320, "currentPage": 120, "status": "READING|DONE|DROPPED|LATER",
    "rating": null, "oneLineReview": null, "startedAt": null, "finishedAt": null, "createdAt": "…",
    "notes":   [{"type": "MEMO|QUOTE", "content": "…", "page": null, "createdAt": "…"}],
    "records": [{"startedAt": "…", "endedAt": "…", "source": "TIMER|MANUAL", "endedBy": null, "startPage": null, "endPage": null, "memo": null}]
  }],
  "campStays": [{"enteredAt": "…", "leftAt": "…"}],
  "monthlyGoals": [{"month": "2026-11", "goal": 3, "changes": [{"at": "2026-11-03", "from": 1, "to": 3}], "updatedAt": "…"}],
  "excluded": ["공유방 대화 스냅샷", "공유방 참여·초대", "광장 대화", "이웃 추천", "닉네임·아바타", "계정 정보·복구 코드"]
}
```

- 서버 id·userId는 파일에 넣지 않는다. 같은 ISBN 책은 합치지 않고 파일 순서대로 각각 만든다.
- 독서 기록은 `status=DONE`(끝난 구간)만, 모닥불은 `left_at`이 있는 구간만 담는다.
- 가져온 공유방 스냅샷(`book_room_archive`)은 빼고 `excluded`와 미리보기에 적는다.
- 모닥불 구간의 `room_id`는 복원 때 `0`으로 넣는다(외래키 없음, 합산은 시각만 쓴다).

## 서버 (`backend/…/backup/`)

파일 3개 + dto 1개. 기존 패턴 그대로 Controller → Service → Repository.

- `BackupController`
  - `GET /me/backup` → 내보내기 JSON (파일 이름은 화면이 정한다).
  - `POST /me/backup/preview`, `POST /me/backup/import`: `HttpServletRequest`로 받아 **Content-Length가 없거나 10MiB 초과면 413**, 넘지 않으면 `ObjectMapper.readTree`. 손상 JSON은 400 `BAD_BACKUP`.
- `BackupService`
  - `export(userId)`: `@Transactional(readOnly, isolation=REPEATABLE_READ)` 한 스냅샷에서 책·메모·DONE 기록·닫힌 모닥불·월 목표를 읽어 조립. 직렬화 크기 10MiB 초과면 413 `BACKUP_TOO_LARGE`.
  - `parse(JsonNode)`: 허용한 필드만 읽어 새 값으로 만든다(모르는 필드는 저장되지 않는다. 원문은 로그에 남기지 않는다). 검사:
    - `format`/`version==1`, 미지원 버전·형식은 400 한국어.
    - 책: 제목 1~200(공백만 불가), 저자 ≤200, ISBN ≤20, 표지 ≤1000 & `http(s)://`만, 쪽수 null 또는 1~9999, 현재 쪽 0~(총쪽|9999), 상태 4종, **READING 최대 1권**, 별점 null/1~5, 한줄평 ≤500, 시작 ≤ 완독.
    - 메모: 종류 2종, 1~2000자, 쪽 null/0~9999.
    - 기록: 출처·끝낸 방법 enum, `1분 ≤ 끝−시작 ≤ 10시간`, 끝 ≤ 지금, 쪽 0~9999, 메모 ≤500.
    - 모닥불: `leftAt ≥ enteredAt + 1분`, `leftAt ≤ 지금`.
    - 월 목표: `YYYY-MM` 중복 없음, 1~99, changes는 `{at:YYYY-MM-DD, from, to}` 배열.
    - 모든 시각은 `Instant.parse`. 첫 오류에서 "3번째 책의 제목…" 식 400 `BAD_BACKUP`.
  - `preview(userId, node)`: parse + 빈 책장 검사(쓰기 없음) → 개수·백업 날짜·`excluded` 반환.
  - `restore(userId, node)`: 한 트랜잭션. `userRepository.lock` → `idempotency_key`(`backup:<backupId>`) 조회: 있으면 해시 같을 때 저장된 결과 반환, 다르면 409 `BACKUP_ID_REUSED` → 다시 parse·빈 책장 검사(아니면 409 `NOT_EMPTY`) → 가입 때 자동 생성된 기본 목표 행 지우고 삽입 → 결과·해시를 `idempotency_key`에 저장. 해시는 `SHA-256(Jackson으로 다시 쓴 JSON 문자열)`.
  - 빈 책장: 책·독서 세션(모든 상태)·모닥불(열린 것 포함)·공유방 참여·개설·받은 추천이 0, 월 목표는 행이 0이거나 `changes=[]`인 1행(가입 기본값)뿐.
- `BackupRepository`: SELECT 5개, INSERT 5개(`book … returning id`, `book_note`, `reading_session(status DONE, last_check_at=ended_at)`, `camp_stay`, `monthly_goal`), 빈 검사 1개(한 쿼리에 `exists` 묶음), 기본 목표 삭제 1개.
- `dto/BackupPreview` record: `exportedAt, books, notes, records, campStays, monthlyGoals, excluded`.
- 복원은 기존 서비스(타이머·푸시·공유방 이벤트)를 거치지 않고 Repository로 직접 넣는다 → 실행 중 타이머·과거 목표 수정 API 우회 경로가 생기지 않는다.

## 화면 (`frontend/js/account.js`, `css/common.css` 조금)

- 내 계정 메뉴에 세 번째 갈래 `책장 백업`(책·메모·독서 기록을 파일로 보관해요) → `ACCT.view='backup'`.
- 백업 화면: 설명 1줄 + [내 책장 다운로드] + [백업 파일 가져오기](숨긴 `<input type=file accept=".json,application/json">`).
  - 다운로드: 켜진 스탠드가 있으면 "스탠드를 끄고 받아 주세요"로 멈춤. `flushBookSave()`로 대기 중 저장을 먼저 끝내고 실패하면 멈춤. `GET /me/backup` → Blob(`application/json;charset=utf-8`) → `독서마을_책장_YYYY-MM-DD.json`(한국 날짜, 앱 이름은 복구 코드 파일과 같은 "독서마을"). 토스트는 "파일을 내려받기 시작했어요"(저장 완료라고 단정하지 않음).
  - 가져오기: 파일 읽기 → `JSON.parse`(실패: "백업 파일을 읽지 못했어요") → `POST /me/backup/preview` → 미리보기(백업 날짜·책/메모/기록 수·"공유방 대화 스냅샷 등은 담기지 않아요") + [이 책장에 복원]/[취소] → `POST /me/backup/import` → 책·스탠드·달력 다시 불러오기(`loadBooks`, `loadSession`, `calReset`) → 완료 토스트.
  - 409 `NOT_EMPTY`: "기록이 있는 책장에는 가져올 수 없어요. 지금 계정의 복구 코드를 먼저 보관한 뒤 다른 브라우저의 새 책장에서 가져와 주세요."
- 복구 코드 파일과 다르다는 한 줄: "복구 코드는 이 파일에 들어가지 않아요."
- 프로토타입 모드는 [내 계정] 버튼 자체가 없으므로 따로 숨길 것이 없다.

## 테스트

- 서버 `BackupTest`(ApiTestBase):
  1. 왕복: 네 상태 책·같은 ISBN 2권·쪽수 없는 책·한글/이모지/`<script>` 메모·자정 경계 기록·겹친 스탠드/모닥불·과거 월 목표 이력 → 내보내기 → 새 사용자 복원 → 다시 내보내기, `backupId`·`exportedAt` 빼고 같음. 실행 중 세션·열린 모닥불·가져온 스냅샷은 빠짐.
  2. 다른 사용자 데이터가 안 섞임.
  3. 빈 책장 아님 → preview·import 409, 아무것도 안 바뀜. 가입 기본 목표 1행만 있으면 허용.
  4. 같은 파일 재전송 → 같은 결과, 책 중복 없음. 같은 backupId 다른 내용 → 409.
  5. 잘못된 파일 → 400이고 일부도 안 들어감(READING 2권, 미지원 버전, 손상 JSON, 10MiB 초과 413, `javascript:` 표지).
- 화면 `tests/scenarios.test.js`: 백업 갈래 열기·다운로드 Blob 이름·미리보기 → 복원 흐름(가짜 `API`).
- `npm run verify`, `backend/gradlew test`, 화면이 바뀌므로 `npm run e2e` + 실제 브라우저 확인.

## 문서

DECISIONS #106(위 "달라진 점" 포함), DATA_API(세 경로·형식), SPEC·FEATURE_DEFINITION·FEATURE_GUIDE(내 계정 → 책장 백업), README 진행 상태. AGENTS의 인증 목록은 바뀌지 않음(세 경로 모두 로그인 필요).

## 검토 반영 (2026-11-28, 에이전트 검토 NEEDS CHANGES → 아래로 고침)

위 검사 목록보다 이 절이 우선한다. 원칙: **내보낸 정상 파일은 반드시 다시 가져와진다.**

1. 현재 쪽은 0~9999만 본다(서버가 총쪽보다 큰 현재 쪽을 저장할 수 있다).
2. 기록 "끝 ≤ 지금"을 뺀다(직접 기록은 그날 정오 기준이라 미래 시각일 수 있다). 대신 `startedAt`의 한국 날짜 ≤ 오늘. 1분~10시간은 유지.
3. 표지 URL이 `http(s)://`가 아니거나 비면 거절 대신 `null`(기본 표지).
4. `flushBookSave()`가 실패하면 `false`를 돌려주게 고치고 다운로드가 그것을 본다.
5. `backupId`는 UUID 형식만. `idempotency_key`에 `path='/me/backup/import'`, `status=200`으로 저장하고, 같은 키가 다른 경로로 있으면 409.
6. 길이 검사는 `codePointCount`(Postgres와 같은 글자 수).
7. 내보내기 순서는 모두 `id asc`, 복원은 `created_at`·`updated_at`·`changes`를 파일 값으로 넣는다 → 왕복 테스트가 결정적이다.
8. 월 목표는 이번 달(한국) 이하만, changes의 `from`/`to`는 1~99.
9. (뺌) 응답을 잃은 뒤 미리보기를 다시 하면 409 — 화면은 복원 재시도 때 미리보기를 거치지 않고 import를 다시 부른다.

## 뺀 것

- 합치기·덮어쓰기·자동 주기 백업, 프로토타입 변환기: 가계획대로 후속.
- 배열 건수 제한: 10MiB가 막는다. 큰 계정에서 느려지면 추가.
- 기록 출처 표시: 순위·보상이 생기면 추가(가계획 그대로).
