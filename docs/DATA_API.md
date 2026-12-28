# 데이터와 API 설계

스택 가정: Java 21, Spring, jOOQ, Flyway, PostgreSQL. **내 방 부분은 `backend/`에 구현됐다** (아래 "구현 상태와 차이").

## 이웃집 추천의 프로토타입 저장 (2026-11-18, 화면은 아직 localStorage — 서버 API는 구현됨, 아래 "이웃집 책 추천")

- `myroom-proto-v1`의 `S.recommendations`에 집 ID별 미확인 추천 한 권을 저장한다. 이전 저장 상태에는 빈 객체를 추가한다. 체험판의 키 `neighbor-0`~`neighbor-7`은 시연용 이웃집이고 `me`는 내 집이다. **서버 연결 모드**에서는 방문한 친구 집의 키가 그 사람의 공개 번호이고(집 칸이 바뀌어도 다른 친구의 책이 보이지 않게), 모두 서버에서 다시 받는 값이라 불러온 직후와 로그인 때 비운다(결정 #107).
- 값은 `{from, book:{title,author,cover,isbn}, at}`다. `at`는 Unix 밀리초이며 표시 날짜는 한국 시간을 사용한다. 독서 메모·평점·진행률은 복사하지 않는다. 현재 읽는 책이나 완독 목록에서 선택한 순간의 책 정보만 복사한다.
- 이미 차 있는 집은 덮어쓰지 않으며, 집 주인이 확인하면 해당 키를 삭제한다. 원본 책 목록은 변경하지 않는다. 추천받은 사람의 독서 목록은 집 주인이 [나중에 읽을 책에 담기]를 고를 때만 `LATER` 책 하나가 더해진다(결정 #121).
- 실제 사용자 간 API는 `neighbor` 패키지에 구현됐다(결정 #62): 발신자의 책 소유·현재 상태와 받는 집의 빈 칸을 서버에서 검사하고, 집별 미확인 한 권은 DB 부분 유니크 인덱스로 원자적으로 보장하며, 확인은 집 주인 본인만 한다. 화면은 아직 이 API에 연결되지 않았다. 프로토타입의 집 주인 시점 테스트 도구는 실제 인증 기능이 아니다.

## 백엔드 역할 분리 (2026-11-18)

`Controller`는 HTTP 입출력, `Service`는 검증·기능 규칙·트랜잭션, `Repository`는 jOOQ SQL 실행을 담당한다. 요청·응답은 각 기능의 `dto/` record로 선언한다. SQL은 Java에 직접 작성하고 값은 `?`로 바인딩한다. DB 스키마와 아래 API 계약은 유지한다. PATCH의 필드 생략/null과 숫자 타입 검사를 보존하기 위해 일부 요청 필드는 `JsonNode`를 사용한다. 수정 예시는 `backend/README.md`를 참고한다.

## 구현 상태와 차이 (`backend/`, 2026-11-17)

구현한 범위: **공유방 개방 알림 켜기·끄기(`PUT·DELETE /rooms/{id}/alarm`)와 내 서재로 가져오기(`POST /rooms/{id}/import`, 책의 공유방 탭 `GET /books/{id}/rooms`, 테이블 `room_alarm`·`book_room_archive`는 `V12__room_alarm_archive.sql`)**, 이웃집 책 추천(`GET /neighbors/{publicId}`, `POST /neighbors/{publicId}/recommendation`, `GET /me/recommendation`, `POST /me/recommendation/confirm`, `neighbor` 패키지, 테이블 `neighbor_recommendation`은 `V11__neighbor_recommendation.sql`)**, 책 검색(`GET /books/search`, 국립중앙도서관, 인증키 설정 전에는 503)과 **마을 게시판 읽기(`GET /rooms`)·광장 채팅(`GET·POST /plaza/messages`, `village` 패키지, 테이블 `shared_room`·`room_participant`·`plaza_message`는 `V8__village.sql`)**, 내 방(책·메모·스탠드 타이머·직접 기록·완독/포기·거울 아바타·달력/월 목표·푸시 구독과 알림 대상 선정). **공유방 개설(`POST /rooms`)·초대 미리보기·닫기는 `room` 패키지(V9)로 구현했고, 입장(`POST /rooms/join`)·나가기·보관 동의·대화(`GET·POST /rooms/{id}/messages`)·읽음(`POST /rooms/{id}/read`)도 같은 패키지에 있다(테이블 `room_message`는 `V10__room_message.sql`). 개방·종료 배치, 광장 접속 인원(`/plaza/presence`), 구글 로그인·`room_alarm`·`invite_code` 사용 로직·실제 VAPID 전송·공유방/일 단위 배치는 아직 없다.** 아래는 이 문서의 설계와 구현이 다른 곳이다. 확정 규칙(결정 #16, #17, #24, #26, #36, #39, #41 등)은 바꾸지 않았다.

| 영역 | 구현 (이 문서와 다른 점) |
|---|---|
| 인증 | **게스트 로그인(기본, 결정 #84) 또는 구글 로그인 + Bearer 세션 토큰**(결정 #68). 화면은 `POST /auth/guest`(기기 키)로 가입 없이 시작한다. `POST /auth/google`은 구글 ID 토큰으로 같은 응답을 준다. `POST /auth/google`로 구글 ID 토큰을 보내면 서버가 확인하고 `{token, expiresAt, newUser, user}`를 돌려준다. 이후 모든 요청에 `Authorization: Bearer <token>`(`UserIdFilter`, 없거나 틀리거나 만료면 401). 개발용 `X-User-Id` 헤더와 `POST /dev/users`는 **`dev` 프로파일에서만** 열린다(운영에서는 무시). 아래 "인증 API" 참고 |
| 시각 | 서버 `Clock`으로 `now()`를 정하고, 응답의 시각은 모두 UTC(`...Z`) ISO 문자열. 날짜 자르기(달력·월 목표·직접 기록)는 `Asia/Seoul` |
| 멱등키 | `Idempotency-Key` 헤더. `idempotency_key(user_id, key, path, status, body)`에 **성공 응답만** 저장하고 재전송이면 그대로 돌려준다. 같은 키를 다른 경로에 쓰면 422. 적용: `POST /books`, `/books/{id}/notes`, `/books/{id}/finish`, `/drop`, `/sessions/start`, `/{id}/stop`, `/{id}/check`, `/{id}/confirm`, `/sessions/manual`. (`PUT`·`PATCH`·구독 저장은 원래 멱등) |
| 아바타 | 표에 없던 **`PUT /me/avatar`**를 만들었다. 모르는 키는 버리고, 모르는 값·빠진 키는 기본값으로 채우며, **400은 해금 조건 미충족일 때만**(glasses는 책 1건 이상, beanie는 `DONE` 10권 이상). `GET /me`에 `avatar`가 들어 있다 |
| 닉네임 | **`PUT /me/nickname`** body `{nickname}` → 200 `/me`와 같은 모양. **언제든 다시 바꿀 수 있다**(사람을 구분하는 값은 닉네임이 아니라 공개 번호 `publicId`, 결정 #69). 한글(완성 글자·자음·모음)·영문(ASCII)·숫자만 1~5자이고 이모티콘·특수문자·공백(앞뒤 포함)은 400 `BAD_NICKNAME`(없거나 null도 400). 없는 사용자 404. 첫 로그인 직후 닉네임 정하기와 바꾸기가 같은 API다. 사용자 생성(`/dev/users`)도 같은 규칙이고, 닉네임을 안 주면 임시 닉네임 `손님`을 쓴다(개발용, 핸들은 없다) |
| 책 | `GET /books?status=`, `GET /books/{id}`, `GET /books/{id}/notes`를 더했다. 전체 쪽수는 1~9999이고 0·음수는 비움, 9999 초과는 9999로 맞춘다(프로토타입과 같다). `PATCH`의 현재 쪽은 소파의 현재 쪽 칸에 직접 쓴 값이라 줄일 수 있고(오타 정정, 결정 #132, 음수는 무시, 소수는 반올림, 9999 초과는 9999로 맞춘다 — 결정 #133) 현재 쪽에 쓴 값이 전체 쪽수보다 크면 전체 쪽수까지로 자른다(결정 #133). 전체 쪽수만 줄일 때는 읽은 쪽을 건드리지 않아 현재 쪽이 전체보다 클 수 있고, 그때는 퍼센트만 100으로 막는다. **메모·스탠드 끄기·직접 기록·완독은 현재 쪽을 전체 쪽수까지만** 올리고 완독 때 넘은 값을 전체 쪽수로 줄인다. `percent`는 서버가 반올림해 내려준다. 포기한 책의 `finished_at`은 비운다. 메모·인용구는 `DELETE /books/{bookId}/notes/{noteId}`(204)로 지우고, 지워도 현재 쪽은 줄지 않는다(결정 #72) |
| 세션 | `RUNNING`뿐 아니라 **`NEEDS_CONFIRM`도 사용자당 1개 인덱스에 포함**해(확인 필요 상태도 켜진 것), 그 사이 새로 켤 수 없다(409 + 기존 세션). 컬럼 추가: `memo`, `needs_confirm_at`(전환 시각), `check_notified_for`·`confirm_notified_at`(푸시 중복 방지). 켠 지 3시간이 넘은 `RUNNING`은 10분 배치를 기다리지 않고 **요청 시점에도** `NEEDS_CONFIRM`으로 바꾼다(`check`·`stop`·`GET /sessions/current` 등. 3시간 확인 우회 방지) |
| stop / confirm | `stop` 본문 `{endPage?, totalPages?(모르던 책만), memo?, endedBy?(LAMP/PIP/NOTIFICATION)}`. 메모는 세션과 책의 `MEMO` 노트로 남는다. `NEEDS_CONFIRM`에서 `stop`하면 `last_check_at`까지만 기록한다(1분 미만이면 `DISCARDED`). `confirm` 본문 `{until: LAST_CHECK \| MINUTES, minutes?, discard?}`: `LAST_CHECK`는 '계속'을 한 번도 안 눌렀으면 1시간으로 기록(프로토타입 [1시간 읽은 걸로 기록]), `MINUTES`는 1~600분이고 켠 뒤 지난 시간 안 |
| 직접 기록 | 본문 `{minutes(1~600), daysAgo(0·1) 또는 date(YYYY-MM-DD, 오늘·어제), endPage?, memo?}`. 선택한 한국 날짜 정오에 저장. 미래 날짜는 400 `FUTURE`, 그저께보다 앞은 400 `TOO_OLD`(2026-11-30, 결정 #111). 소파에 `READING` 책이 있어야 한다 |
| 모닥불 시간 | 공유방 장면에 머문 시간은 **`camp_stay`**(user_id, room_id(외래키 없음), entered_at, left_at)에 서버 시각으로 저장한다(결정 #65, `reading_session`에 넣지 않는다). 사용자당 열린 입장(left_at 없음)은 하나. 오늘 읽은 시간(`GET /me/reading-time`)과 달력에 더하고, 스탠드 기록과 겹치는 구간은 구간 합집합으로 한 번만 센다. 방의 종료 시각까지만 센다 (결정 #53). 1분 미만은 저장하지 않는다 |
| 완독·포기 | `READING` 책만 가능(이미 처리된 책이면 같은 결과로 200, `LATER`는 409). 켜진 스탠드는 같이 끄고(1분 미만은 `DISCARDED`), `NEEDS_CONFIRM`이면 409 `NEEDS_CONFIRM`. 별점 0은 해제, 한줄평 500자까지 |
| 달력 | `streak`는 **이번 달 조회에서만 숫자**이고 지난 달은 `null`. 이번 달보다 뒤의 `month`는 400. `days`는 그 달 날짜만, `streak`는 전체 기록으로 계산. 확인용 **`GET /me/goal`**을 더했다(첫 조회 때 기본 1권 행 생성). `PUT /me/goal`이 같은 값이면 변경 기록을 늘리지 않는다. `changes`의 `at`은 한국 날짜(`YYYY-MM-DD`), 새 사용자의 첫 변경은 기본 1권에서 시작한다(`1→N`). `app_user.monthly_goal` 컬럼은 서버에 없었으므로 이관은 필요 없다 |
| 푸시 구독 | `POST` 본문은 브라우저 `PushSubscription` 그대로(`{endpoint, keys:{p256dh, auth}}`, 평평한 모양도 허용), endpoint는 `https://`. 다른 사용자가 같은 endpoint를 저장하면 그 기기의 주인이 바뀐다. `DELETE`는 `?endpoint=` 또는 본문 `{endpoint}`로 내 구독만 지우고 없어도 204 |
| 알림 선정 | 1분 배치(`NotificationBatch`)가 대상을 DB에서 먼저 "보냈음"으로 표시한 뒤 보낸다(`PushSender` 인터페이스, 구현은 VAPID로 실발송하는 `WebPushSender`, 키가 없으면 로그만 남긴다. 본문은 RFC 8291 `aes128gcm` 암호화 JSON `{type,title,body,screen,refId}`, 푸시 서비스가 404·410이면 `GONE`, 그 밖의 거절·오류는 `FAILED`로 구독을 둔다). 60분 확인은 `last_check_at + 60분`을 **지났을 때**(정확히 60분은 아직)이고 `last_check_at` 값마다 한 번, 3시간을 넘긴 `RUNNING`은 제외. 확인 필요는 `NEEDS_CONFIRM` 전환 뒤 한 번. 보낼 기기가 없어도 선정(표시)은 되어 나중에 구독해도 지난 알림은 오지 않고, 표시 후 전송이 실패하면 다시 보내지 않는다(중복보다 누락). 전송이 `GONE`이면 구독 삭제. VAPID 키는 환경변수 `VAPID_PUBLIC_KEY`·`VAPID_PRIVATE_KEY`·`VAPID_SUBJECT` |
| 배치 | 구현: 10분(`SessionBatch`, 3시간 초과 → `NEEDS_CONFIRM`), 1분(`NotificationBatch`, 60분 확인·확인 필요 푸시). `app.scheduling.enabled=false`로 끌 수 있다. 1시간(`PlazaBatch`, 24시간이 지난 광장 글 삭제). 나머지 배치(공유방 개방·종료·D-1 알림)는 없음 |
| 테스트 | `backend/`의 `./gradlew test` (실제 PostgreSQL: Docker 없으면 zonky embedded-postgres, 루트 사용자는 `TEST_DATABASE_URL`로 외부 DB 지정). 시간대가 달라도 같은 결과임을 `-Dtest.tz=America/Los_Angeles`로도 확인 |

## 테이블

### 계정

| 테이블 | 컬럼 | 제약 |
|---|---|---|
| `app_user` | id, public_id, nickname, avatar(JSON), status, beta_tester, created_at | **public_id**: 다른 사람에게 보이는 무작위 UUID(v4, 유일, 바뀌지 않음, DB가 만든다). **핸들은 없다**(결정 #69). 순번인 `id`는 밖으로 나가지 않는다. **nickname은 한글·영문·숫자만, 공백 없이 1~5자**(이모티콘·특수문자·공백 금지, 겹쳐도 됨. 결정 #67, DB 제약 `app_user_nickname_rule`). `nickname_chosen_at`: 닉네임을 직접 정한 시각, 비어 있으면 임시 닉네임(`needsNickname`, 결정 #68). 월 목표는 `monthly_goal` 테이블(월별 이력, 결정 #39) |
| `auth_identity` | id, user_id, provider, provider_user_id, created_at | unique(provider, provider_user_id). 구글은 `provider='google'`, `provider_user_id`=구글 계정 고유 ID(`sub`) (결정 #67) |
| `auth_session` | token_hash(SHA-256 16진수 64자, 기본키), user_id(사용자와 함께 삭제), created_at, expires_at | 로그인 세션. 토큰 원문은 저장하지 않는다. 30일 뒤 만료(고정), 로그인할 때 그 사용자의 만료 세션을 지운다 (결정 #68) |
| `invite_code` | code, created_by, max_uses, used_count, expires_at | |

`avatar` 예: `{"color":"#ffd6e4","expr":"happy","face":"glasses","head":"bow","prop":"mug"}` (3D 유령, 결정 #23)

| 필드 | 값 | 기본 | 해금 조건 |
|---|---|---|---|
| `color` | 유령 몸 색. 허용 색 8가지 중 하나 (`#f6f3ff` `#fff1d6` `#ffd6e4` `#cdf0e0` `#cfe4fb` `#e0d4fa` `#fff0a8` `#d9dce6`) | `#f6f3ff` | 없음 |
| `expr` | 표정: `normal` `happy` `surprised` `sleepy` `wink` | `normal` | 없음 |
| `face` | 얼굴 장식: `none` `glasses` `sunglasses` `bandaid` | `none` | `glasses`는 첫 책 기록 후 |
| `head` | 머리 장식: `none` `beanie` `bow` `crown` `sprout` | `none` | `beanie`는 완독 10권 이상 |
| `prop` | 손에 든 소품: `none` `book` `mug` `lantern` `balloon` | `book` | 없음 |

- 서버는 저장할 때 위 허용 값만 받고, 해금 조건을 만족하지 않는 값은 400으로 거절한다 (클라이언트 잠금은 표시용).
- 모르는 키와 값은 버리고 기본값으로 채운다. 새 항목을 추가해도 기존 데이터가 깨지지 않게 하기 위해서다.
- 이전 구조(`style`, `hair`, `skin`, `top`, `bottom`, `acc`)는 사용하지 않는다. 베타 전이라 이전 데이터는 옮기지 않고 기본값으로 시작한다. 프로토타입은 `expr`이 없는 저장 값을 기본 유령으로 바꾼다.
- 공유방, 마을, 이름표에는 이 JSON을 그대로 내려주고 클라이언트가 그린다 (이미지로 굽지 않는다).

### 책과 기록

| 테이블 | 컬럼 | 제약 |
|---|---|---|
| `book` | id, user_id, isbn, title, author, cover_url, total_pages, current_page, status(`READING`/`DONE`/`DROPPED`/`LATER`), rating, one_line_review, started_at, finished_at | `finished_at`은 `timestamptz`(연도 포함)이고 달력·월 완독 수는 `Asia/Seoul` 기준 연-월로 센다. 프로토타입의 `finishedAt`(`YYYY.M.DD`)은 이 값의 날짜 부분이다. `READING`은 사용자당 1개. 화면에서 `DROPPED`는 "포기한 책". 퍼센트는 저장하지 않고 `current_page ÷ total_pages`로 계산(100% 상한). `total_pages`가 없으면 퍼센트 없음. `current_page`는 줄지 않는다(메모에 더 작은 쪽을 적어도 유지) |
| `book_note` | id, book_id, type(`MEMO`/`QUOTE`), content, page, created_at | |
| `reading_session` | id, user_id, book_id, started_at, ended_at, last_check_at, status(`RUNNING`/`DONE`/`NEEDS_CONFIRM`/`DISCARDED`), source(`TIMER`/`MANUAL`), ended_by(`LAMP`/`PIP`/`NOTIFICATION`/`CONFIRM`/`FINISH`/`MANUAL`), start_page, end_page | `RUNNING`은 사용자당 1개 (부분 유니크 인덱스) |

### 공유방

| 테이블 | 컬럼 | 수명 |
|---|---|---|
| `shared_room` | id, created_by, kind(`SAME`/`OWN`), isbn, title, visibility(`INVITE`/`PUBLIC`), max_participants, invite_code, open_at, close_at, status(`SCHEDULED`/`OPEN`/`CLOSED`), closed_at, open_notified_at, expire_notified_at | 종료 후 3일. `expire_notified_at`: 가져오기 마감 D-1 푸시를 보냈음(선점)을 표시하는 시각(결정 #126). `open_notified_at`: 개방 알림을 보냈음(선점)을 표시하는 시각 — 즉시 열린 방은 개설 때 채운다(결정 #64). `status`는 보조값이고 화면·API는 시각으로 계산한다. `isbn`은 `SAME`에서 필수, `OWN`은 비움. invite_code unique(8자리, 헷갈리는 글자 `I O 0 1` 제외). max_participants 2~10 |
| `room_participant` | room_id, user_id, book_id, joined_at, agreed_at(보관 동의), last_read_at, left_at | 종료 후 3일. unique(room_id, user_id). `book_id`는 이 방에서 내가 읽는 책 (`SAME`은 방의 책과 같은 ISBN, `OWN`은 내가 고른 책, 없을 수 있음). 가져오기는 `book_id`의 책에 붙인다 |
| `room_message` | id, room_id, user_id, content(최대 300자), page(같은 책 방, 1~9999, 없을 수 있음), created_at | 종료 후 3일. 보낸 글은 삭제·수정하지 않는다(#53). 나간 사람의 글은 남긴다 (결정 #38). 방이 지워지면 함께 지워진다(`ON DELETE CASCADE`). DB도 내용 1~300자(공백만은 안 됨)·`page` 1~9999를 지킨다. 인덱스 `(room_id, id)`, `(user_id, created_at)` |
| `room_open_log` | id, user_id, room_id(외래키 없음), opened_at | 영구(사용자와 함께 삭제). 개설할 때마다 한 줄. 예정 방을 취소하면 `shared_room` 행이 지워지므로, "하루(한국 시간) 3번, 취소해도 센다"(#53)를 세려면 방과 따로 남긴 이 기록이 필요하다. 동시 2개는 이 기록이 아니라 `shared_room`을 시각으로 센다 (결정 #59) |
| `book_room_archive` | id, user_id, book_id, room_id, room_title, opened_at, closed_at, snapshot(JSON), imported_at | 영구. unique(book_id, room_id)이고 **한 사람이 한 방은 한 번만**(unique(user_id, room_id)). `room_id`는 방이 3일 뒤 지워져도 남도록 **외래키를 걸지 않는다**. 책이 지워지면 함께 지워진다. 스냅샷은 객체 `{roomType, title, openedAt, closedAt, messages:[{mine, author, page, content, createdAt}]}`이고 다른 참여자는 `author`가 `참여자 A`·`B`…(처음 말한 순서)로 익명이며 사용자 id·닉네임이 들어 있지 않다 (결정 #63) |

### 마을 광장

| 테이블 | 컬럼 | 수명 |
|---|---|---|
| `plaza_message` | id, user_id, content(최대 300자, 결정 #93), created_at | 24시간. 공유방 3일(`room_message`)보다 짧다. 책·방과 무관한 공개 대화라 `user_id`만 둔다. 신고·차단은 공개 가입 전에 만든다(#41) |

### 이웃집 책 추천

| 테이블 | 컬럼 | 수명 |
|---|---|---|
| `neighbor_recommendation` | id, to_user(집 주인), from_user, isbn, title, author, cover_url, message, created_at, confirmed_at | 확인해도 행은 남긴다(`confirmed_at` 기록). 받는 사람·보낸 사람이 탈퇴하면 함께 삭제. **집마다 `confirmed_at`이 없는 행은 한 개**(부분 유니크 인덱스 `to_user WHERE confirmed_at IS NULL`). DB도 자기 집 추천 금지(`from_user <> to_user`)·제목 비움 금지·`confirmed_at >= created_at`를 지킨다. 책 정보는 추천할 때 복사한 값이라 원본 책을 바꾸거나 지워도 영향이 없다(평점·진행률은 복사하지 않고, 메모·한줄평은 보낸 사람이 고른 문구 `message` 하나만 담는다, V24, 결정 #135) |

### 친구 (결정 #107)

| 테이블 | 컬럼 | 수명 |
|---|---|---|
| `friendship` | id, user_lo, user_hi(두 사람의 내부 id를 정렬한 쌍, **유일**), requester(마지막 요청을 보낸 쪽), status(`PENDING`/`ACCEPTED`/`ENDED`), requested_at, accepted_at, ended_at | 두 사람 사이 행은 하나. 거절·취소·삭제는 지우지 않고 `ENDED`+`ended_at`(24시간 재요청 대기 계산), 다시 요청하면 같은 행을 `PENDING`으로 되살린다. 계정 행이 지워지면 함께 삭제. 책장 백업(#106)에는 담지 않는다 |

### 사주방 (결정 #151)

| 테이블 | 컬럼 | 수명 |
|---|---|---|
| `saju_result` | user_id(**기본 키**), day_element, lacking_element(둘 다 `WOOD`·`FIRE`·`EARTH`·`METAL`·`WATER`), updated_at. `V25__saju_result.sql` | 사람마다 한 줄, 다시 보면 덮어쓴다. 생년월일·태어난 시간은 서버에 오지 않는다. 이벤트가 끝나도 행은 남고 내려 주지만 않는다. 계정 행이 지워지면 함께 삭제. 책장 백업(#106)에는 담지 않는다 |

### 알림

| 테이블 | 컬럼 | 제약 |
|---|---|---|
| `push_subscription` | id, user_id, endpoint, p256dh, auth, user_agent, created_at | unique(endpoint). 기기마다 한 행. 전송이 404·410이면 삭제 |
| `room_alarm` | user_id, room_id, created_at | unique(user_id, room_id). 창문 [알림 받기]를 켜면 생성, 끄면 삭제. 방이 지워지거나(취소·3일 삭제) 사용자가 방을 나가면 함께 지워진다 |
| `camp_stay` | id, user_id(사용자와 함께 삭제), room_id(외래키 없음: 방이 지워져도 남는다), entered_at, left_at | 모닥불에 머문 시간(결정 #65). 열린 입장(left_at 없음)은 사용자당 하나(부분 유니크). 저장된 입장은 1분 이상(CHECK). 영구 |

웹 알림(Notification)은 페이지를 열어 둔 동안만 오기 때문에, 창을 닫은 뒤에도 받으려면 서버가 웹 푸시(VAPID)로 보낸다. iOS 웹은 홈 화면에 추가한 경우에만 받을 수 있다. 앱은 같은 내용을 로컬 알림과 푸시로 보낸다.

### 꾸미기 (상용화 대비, 지금은 기본값만)

| 테이블 | 컬럼 | 지금 |
|---|---|---|
| `furniture_type` | code(`SHELF`,`CALENDAR`,`SOFA`,`MIRROR`,`WINDOW`,`LAMP`) | 코드 고정 |
| `room_furniture` | user_id, furniture_code, skin_id, pos_x, pos_y, rotation | skin_id=`default` |
| `skin` | id, furniture_code, name, unlock_rule | 기본 스킨 1행씩 |

기능은 `furniture_code`, 외형은 `skin_id`에 묶는다. 에셋은 몸체와 상태 레이어(소파·책, 스탠드·빛)를 분리하고, 앵커 포인트(책 놓는 자리, 앉는 자리, 빛 위치)는 메타데이터로 둔다.

## API (주요)

### 인증 API (결정 #67·#68, 설계: `docs/archive/2026-11-19-google-login-design.md`)

| 메서드 | 경로 | 동작 |
|---|---|---|
| POST | `/auth/google` | body `{idToken}`(화면이 구글에서 받은 ID 토큰). 로그인 필요 없음. 서버가 RS256 서명(구글 공개키 `kid`), `iss`(구글), `aud`(우리 클라이언트 ID, 문자열), `exp`(지나면 거절), `sub`를 확인한다. 성공 200 `{token, expiresAt, newUser, user:{id, publicId, nickname, avatar, needsNickname, recoveryCodeAt}}`. 처음 로그인이면 사용자를 만든다: 공개 번호(`publicId`)는 DB가 무작위 UUID로 만들고, 닉네임은 임시 `손님`, `needsNickname:true`. 실패 401 `INVALID_ID_TOKEN`, 클라이언트 ID(`GOOGLE_CLIENT_ID`)가 없으면 503 `AUTH_UNAVAILABLE`, 구글 키를 못 받으면 503 |
| POST | `/auth/logout` | 이 기기에서 쓴 토큰만 끝낸다(204). 토큰이 없거나 틀리면 401 |
| POST | `/auth/guest` | **게스트 로그인(결정 #84)**. body `{deviceKey}`(기기가 만든 무작위 키, 영문·숫자·`-`·`_` 32~128자, 아니면 400 `BAD_DEVICE_KEY`). 로그인 필요 없음(토큰이 틀려도 무시). 같은 키는 같은 계정이고(서버에는 SHA-256만 저장, `auth_identity.provider='guest'`) 처음이면 계정을 만든다. 성공 200 `{token, expiresAt, newUser, user}`는 구글 로그인과 같고 처음이면 닉네임 `손님`·`needsNickname:true`. 새 계정 만들기는 IP당 한 시간에 30개까지(`GUEST_SIGNUPS_PER_HOUR_PER_IP`), 넘으면 429 `TOO_MANY_GUESTS`(이미 있는 키로 다시 들어오는 것은 세지 않는다). 토큰이 만료돼도 같은 키로 다시 부르면 같은 계정의 새 토큰을 받는다 |
| POST | `/me/transfer-code` | **기기 이전 코드 만들기(결정 #85)**. 화면은 쓰지 않는다(복구 코드로 대신, 결정 #104). 로그인 필요, body 없음. 성공 200 `{code, expiresAt}`: 8자리 일회용 코드(영문 대문자·숫자, `I O 0 1` 제외)와 10분 뒤 만료 시각. 계정마다 하나라서 새로 만들면 이전 코드는 못 쓴다. 서버에는 SHA-256만 `transfer_code`에 두고 원문은 이 응답에서만 보인다 |
| POST | `/auth/transfer` | **이전 코드로 이 기기를 그 계정에 잇고 로그인(결정 #85)**. body `{code, deviceKey}`. 로그인 필요 없음(토큰이 틀려도 무시). 코드는 대소문자·공백·하이픈을 무시하고 한 번만 쓸 수 있다. 성공 200 `{token, expiresAt, newUser:false, user}`(게스트 로그인과 같음). 이 기기 키가 이미 다른 게스트 계정에 이어져 있었으면 그 연결이 코드의 계정으로 옮겨 간다. 코드 모양이 틀리면 400 `BAD_CODE`, 기기 키가 틀리면 400 `BAD_DEVICE_KEY`, 없거나 만료됐으면 404 `INVALID_CODE`, 모양이 맞는 시도가 IP당 10분에 10번을 넘으면 429 `TOO_MANY_ATTEMPTS` |
| POST | `/me/recovery-code` | **계정 복구 코드 만들기(결정 #104)**. 로그인 필요, body 없음. 성공 200 `{code, createdAt}`: 26자리 코드(영문 대문자·숫자, `I O 0 1` 제외). 만료 없이 여러 번 쓰고, 계정마다 하나라 새로 만들면 이전 코드는 바로 못 쓴다. 서버에는 SHA-256만 `recovery_code`에 두고 원문은 이 응답에서만 보인다. 만든 시각은 `GET /me`의 `recoveryCodeAt`(없으면 null) |
| POST | `/auth/recovery` | **복구 코드로 이 기기를 그 계정에 잇고 로그인(결정 #104)**. body `{code, deviceKey}`. 로그인 필요 없음(토큰이 틀려도 무시). 코드는 대소문자·공백·줄바꿈·하이픈을 무시하고 여러 번 쓸 수 있다. 성공 200 `{token, expiresAt, newUser:false, user}`. 기기 키 처리는 `/auth/transfer`와 같다. 코드 모양이 틀리면 400 `BAD_CODE`, 기기 키가 틀리면 400 `BAD_DEVICE_KEY`, 없으면 404 `INVALID_CODE`("코드를 확인해 주세요. 새로 만든 코드가 있다면 가장 최근 코드를 입력해 주세요."), 모양이 맞는 시도가 IP당 10분에 10번을 넘으면 429 `TOO_MANY_ATTEMPTS`(`RECOVERY_ATTEMPTS_PER_10MIN_PER_IP`, 켜 둠) |
| GET | `/me/backup` | **내 책장 백업 내려받기(결정 #106)**. 로그인 필요. 200 JSON `{format:"reading-room-backup", version:1, backupId(UUID), exportedAt, timezone:"Asia/Seoul", books:[{isbn, title, author, coverUrl, totalPages, currentPage, status, rating, oneLineReview, startedAt, finishedAt, createdAt, notes:[{type, content, page, createdAt}], records:[{startedAt, endedAt, source, endedBy, startPage, endPage, memo}]}], campStays:[{enteredAt, leftAt}], monthlyGoals:[{month, goal, changes:[{at, from, to}], updatedAt}], excluded:[…]}`. 서버 id·사용자는 넣지 않는다. 끝난 독서 기록·닫힌 모닥불만. 한 스냅샷에서 읽는다. 10MB를 넘으면 413 `BACKUP_TOO_LARGE` |
| POST | `/me/backup/preview` | **백업 파일 검사(결정 #106)**. 로그인 필요, body는 내려받은 파일 JSON 그대로(10MB까지, 넘으면 413). DB를 바꾸지 않는다. 200 `{exportedAt, books, notes, records, campStays, monthlyGoals, excluded}`(개수). 형식·값이 틀리면 400 `BAD_BACKUP`(한국어로 몇 번째 무엇인지), 빈 책장이 아니면 409 `NOT_EMPTY` |
| POST | `/me/backup/import` | **빈 책장에 복원(결정 #106)**. preview와 같은 body·검사를 사용자 잠금 뒤 다시 하고 한 트랜잭션으로 넣는다(일부만 들어가지 않는다). 200은 preview와 같은 모양. 같은 `backupId`·같은 내용을 다시 보내면 처음 결과(중복 없음), 같은 `backupId`에 다른 내용이면 409 `BACKUP_ID_REUSED`. 복원 이력은 `idempotency_key`(key `backup:<backupId>`)에 둔다. 모닥불 구간의 `room_id`는 0(방은 복원하지 않는다) |
| POST | `/dev/login` | **dev 프로파일 전용**(운영에서는 등록되지 않는다). body `{label}`(1~40자, 앞뒤 공백은 다듬는다, 아니면 400 `BAD_LABEL`). 이름(`label`)마다 계정이 하나이고 구글 로그인과 같은 흐름·같은 응답(`{token, expiresAt, newUser, user}`)으로 진짜 Bearer 토큰을 준다. 처음이면 사용자를 만들고(`auth_identity.provider='dev'`, 구글과 제공자가 달라 값이 같아도 다른 계정) 임시 닉네임·`needsNickname:true`이다. 구글 클라이언트 ID 없이 화면 연결을 시작하려는 용도이고, 나중에 구글 로그인으로 바꿀 때는 화면의 로그인 호출만 바꾼다(결정 #71) |
| PUT | `/me/nickname` | 닉네임 정하기·바꾸기. 처음 호출하면 `needsNickname`이 false가 된다 (위 "닉네임" 행) |

- 토큰은 무작위 32바이트(base64url)이고 로그인 응답에서만 볼 수 있다. 모든 요청에 `Authorization: Bearer <token>`으로 보낸다. 같은 계정으로 여러 기기에서 로그인하면 기기마다 다른 토큰이다.
- 구글 키(JWKS)는 6시간 캐시하고 모르는 `kid`가 오면 최소 1분 간격으로 다시 받는다. `alg`가 RS256이 아니거나(none·HS256) `aud`가 배열이면 거절한다.
- **가입은 지금 열려 있다**: 구글 계정이 있으면 누구나 가입된다. 초대 코드(`invite_code` 테이블)·허용 목록 검사는 아직 없다(사용자 결정 필요). 핸들은 없다: 사람은 닉네임(바꿀 수 있음)으로 보이고 공개 번호(무작위 UUID, 고정)로 구분한다(결정 #69).

### 타이머

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/sessions?bookId={책 번호}&limit=5` | **구현(결정 #125)**: 그 책의 내 기록 중 끝난 것(`DONE`)만 최근에 끝난 것부터 `limit`개(기본 5, 1~50) `[SessionResponse]`. 버려진 기록(`DISCARDED`, 1분 미만)·켜져 있는 스탠드는 없다. 남의 책 번호면 빈 목록. `bookId`가 없으면 400 `BAD_BOOK`, `limit`이 범위 밖이면 400 `BAD_LIMIT`. 스탠드 창의 "최근 기록"이 쓴다(새로고침·다른 기기에서도 같은 기록) |
| GET | `/sessions/current` | 접속·화면 복귀 시 호출. `{session, serverNow}` 반환 → 클라이언트가 시계 차이 보정 |
| POST | `/sessions/start` | 이미 `RUNNING`이 있으면 409 + 기존 세션 |
| POST | `/sessions/{id}/stop` | end_page, memo. 서버에서 `ended_at = now()`. 1분 미만은 `DISCARDED`. 이미 `DONE`이면 200 (멱등) |
| POST | `/sessions/{id}/check` | [계속] → `last_check_at = now()` |
| POST | `/sessions/{id}/confirm` | `NEEDS_CONFIRM` 해결: until(`LAST_CHECK`/`MINUTES`)/discard |
| POST | `/sessions/manual` | 직접 기록 |

모든 쓰기 요청에 **멱등키**를 넣어 네트워크 재시도 시 중복 저장을 막는다. 클라이언트가 보낸 경과 시간은 받지 않는다.

**오프라인 기록**: 인터넷이 없어도 스탠드 켜기·끄기, 직접 기록, 메모, 쪽수 입력은 기기에 먼저 저장한다. 각 변경에 멱등키를 붙여 대기열에 쌓아 두고, 연결이 돌아오면 순서대로 서버에 보낸다. 같은 멱등키는 한 번만 반영하므로 재전송해도 중복되지 않는다. 시작 시각은 기기 시각으로 기록하고 서버가 받을 때 `serverNow`와의 차이를 보정한다. 책 검색과 공유방 소식처럼 서버가 있어야 하는 기능은 오프라인에서 직접 입력으로 대신한다.

### 책

| 메서드 | 경로 | 동작 |
|---|---|---|
| POST | `/books` | 소파에 올리기 (`READING`). 서버가 값을 검사한다(결정 #111): 제목 1~200자, 저자 200자까지(`BAD_AUTHOR`), 표지는 `http(s)://` 주소 1000자까지(`BAD_COVER`, 다른 사람 화면에도 그려진다), ISBN은 하이픈·공백을 빼고 10·13자리(`BAD_ISBN`). **`READING`(소파)으로 올릴 때는 `totalPages`가 1~9999로 꼭 있어야 한다**(없거나 0·음수면 400 `PAGES_REQUIRED`, 결정 #134). `status: "LATER"`를 주면 나중에 읽을 책에 담는다(쪽수 없어도 된다)(소파와 상관없음, 같은 ISBN이 이미 담겨 있으면 그 책을 돌려준다, 2026-11-30). 그 밖의 `status`는 400 `BAD_STATUS` |
| PATCH | `/books/{id}` | 현재 쪽(`currentPage`), 전체 쪽(`totalPages`). 퍼센트는 서버·클라이언트가 계산 |
| GET | `/books/search?q=` | 제목·저자·ISBN(10·13자리)·ISBN이 든 링크로 검색 → `[{title, author, totalPages, isbn, coverUrl}]` (최대 10개, 중복 ISBN 제거). 서버가 **제목 검색은 카카오 책 검색을 먼저**(키 `KAKAO_REST_KEY`가 있을 때, 쪽수는 없어 `null`), 없거나 실패·빈 결과면 국립중앙도서관 ISBN 서지정보 API(`SearchApi.do`, 제목 → 없으면 저자 순, ISBN은 정확히)를 호출한다(결정 #83). ISBN·링크·저자 검색은 국립중앙도서관만 쓴다. 카카오 결과는 검색어가 든 제목만 뒤로 보내고(같은 제목·시작하는 제목은 카카오 순서 유지), ISBN이 없거나 ISBN이 아닌 코드인 항목은 뒤로 보낸다. 제목 검색은 50개를 받아 같은 제목 → 검색어로 시작 → 검색어 포함 → 나머지(API 순서) 순으로 정렬해 10개를 주고, `author`의 역할 머리말(`저자 :`·`지은이:`)은 뗀다(결정 #82, 실제 응답 확인). 쪽수는 1~9999만 쓰고 없으면 `null`. 검색어가 비면·ISBN이 틀리면 400, 키가 없으면 503 `SEARCH_UNAVAILABLE`, 외부 실패면 502 `SEARCH_FAILED`. 인증키는 서버 환경변수 `NL_CERT_KEY`에만 둔다 (결정 #56). 로그인 없이 열려 있고, 대신 **IP당 1분에 30번**(`SEARCH_PER_MINUTE_PER_IP`)까지만 받는다. 넘으면 429 `TOO_MANY_REQUESTS`(검색어가 비었어도 한도를 채운 IP는 429가 먼저, 결정 #88). 메모리에만 세므로 서버를 다시 켜면 비워지고 서버가 여러 대면 대마다 센다. 화면 주소는 `CORS_ORIGINS`로 허용한다 |
| GET | `/books?status=` · `/books/{id}` | 내 책 목록(상태별)·한 권. 남의 책은 404. 책 응답에는 `readMinutes`(이 책의 끝난 기록 분 합, 기록마다 내림)와 `readCount`(기록 수)가 있다(2026-11-30). 화면의 "이 책 누적"·책장의 "읽은 시간·기록 N번"은 이 값을 쓰고, 오늘 읽은 시간은 기록이 바뀔 때마다 `GET /me/reading-time`을 다시 받는다 |
| POST | `/books/{id}/notes` | 메모·인용구 (쪽을 적으면 현재 쪽이 더 클 때만 올라간다). `GET`으로 목록, `DELETE /books/{id}/notes/{noteId}`로 삭제(204, 내 책의 메모가 아니면 404 `NOTE_NOT_FOUND`, 현재 쪽은 그대로). CORS 헤더는 로그인 필터의 401 응답에도 붙는다(`CorsFilter`를 가장 앞에 둠) |
| POST | `/books/{id}/start` | **구현(2026-11-30)**: 나중에 읽을 책(`LATER`)을 소파에 올린다(`READING`, 현재 쪽 0, `startedAt` 서버 시각). 선택 body `{totalPages}`로 전체 쪽수를 받을 수 있고, 담아 둔 쪽수도 body도 없으면 400 `PAGES_REQUIRED`(결정 #134). 같은 책 번호라 공유방 기록이 따라온다. `LATER`가 아니면 409 `NOT_LATER`, 소파에 읽는 책이 있으면 409 `ALREADY_READING`, 남의 책은 404 |
| POST | `/books/{id}/finish` | 별점, 한줄평 → `DONE` (실행 중인 세션 자동 종료. 세션이 `NEEDS_CONFIRM`이면 409로 거절하고 확인을 먼저 요구한다. 확인 없이 닫는 경로는 `last_check_at`까지만 기록한다) |
| POST | `/books/{id}/drop` | `DROPPED` |

### 달력과 월 목표

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/me/calendar?month=YYYY-MM` | 생략하면 한국 시간 기준 이번 달. 지난 달도 조회할 수 있다. `{month, days, streak(이번 달만), finishedCount, goal(없으면 null), goalChanges, goalInherited, serverNow}` 반환 |
| GET | `/me/reading-time?date=YYYY-MM-DD` | 한국 날짜 하루의 읽은 시간. 생략하면 오늘. `{date, minutes, serverNow}`. 끝난 스탠드·직접 기록(`TIMER`/`MANUAL`, `DONE`)과 저장된 모닥불 입장을 그 날(한국 0시~24시)로 잘라 **구간을 합쳐** 초를 더하고 분은 내린다. 진행 중인 스탠드·열린 입장은 넣지 않는다(화면이 실시간으로 더한다). 형식 오류는 400 `BAD_DATE`, 오늘보다 뒤는 400 `FUTURE`. 모닥불 입장이 저장되면 달력 `days`·`streak`에도 들어간다(`left_at`의 한국 날짜) |
| PUT | `/me/goal` | body `{monthlyGoal}`. **이번 달 목표만** 바꾼다(지난 달은 바꿀 수 없다, 달 지정 없음). 1~99가 아니면 400. 같은 값을 다시 보내면 200 (멱등) |

- **월별 목표 이력 (결정 #39)**: `monthly_goal(user_id, year_month 'YYYY-MM', goal smallint 1~99, changes jsonb, updated_at)`, unique(`user_id`, `year_month`). `changes`는 `[{at, from, to}]`로 "목표를 바꿨어요" 표시에 쓴다. 같은 한국 날짜 안에서 여러 번 바꾸면 한 번의 변경으로 합치고, 처음 값으로 돌아오면 기록을 지운다.
- **조회 규칙**: 그 달의 행이 있으면 그 값, 없으면 그보다 이른 달 중 가장 최근에 정한 값을 이어받는다(`goalInherited: true`). 이어받기는 앞으로만 가므로 지난 달 값은 이번 달 변경에 영향받지 않는다. 가장 이른 행보다 앞선 달은 `goal: null`("목표 기록 없음"). 새 사용자는 첫 조회 때 이번 달 행을 기본 1권으로 만든다.
- **마이그레이션**: 기존 `app_user.monthly_goal` 값은 **이관한 달의 행으로만** 옮기고 이전 달은 행을 만들지 않는다(이전 달에 현재 값을 채우면 소급 문제가 다시 생긴다). 이관 뒤 `app_user.monthly_goal` 컬럼은 삭제한다.
- 새 테이블: `CREATE TABLE monthly_goal (user_id bigint NOT NULL REFERENCES app_user(id), year_month char(7) NOT NULL, goal smallint NOT NULL CHECK (goal BETWEEN 1 AND 99), changes jsonb NOT NULL DEFAULT '[]', updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (user_id, year_month));`
- 날짜는 모두 `Asia/Seoul` 기준으로 자른다. 서버가 계산해서 내려주고, 클라이언트는 다시 계산하지 않는다 (폰 시간대 차이 방지).
- `days`: 그 달에 독서한 날(`YYYY-MM-DD` 목록). 아래 둘 중 하나라도 있는 날이다.
  - `reading_session`이 `DONE`이고 `source`가 `TIMER`/`MANUAL`인 기록의 `ended_at` 날짜 (`RUNNING`·`NEEDS_CONFIRM`·`DISCARDED`는 제외)
  - `book`이 `DONE`인 `finished_at` 날짜
- `streak`: 오늘에 기록이 있으면 오늘부터, 없으면 어제부터 거꾸로 연속으로 기록이 있는 날 수. 같은 날 여러 번 읽어도 하루. 오늘도 어제도 없으면 0. 월과 상관없이 전체 기록으로 센다.
- `finishedCount`: 그 달에 `finished_at`이 속한 `DONE` 책 수. `DROPPED`는 제외. 화면은 `완독 {finishedCount}/{goal}권`으로 보여준다.
- 목표 달성 알림은 만들지 않는다 (달력에는 알림 표시가 없다, 결정 #24).

### 알림

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/me/push-key` | 화면이 푸시를 구독할 때 쓰는 VAPID **공개키** `{publicKey}`(개인키는 내보내지 않는다, 결정 #126). 키가 없으면 503 `PUSH_NOT_CONFIGURED`. 로그인 필요 |
| POST | `/me/push-subscription` | 알림 권한을 허용한 기기의 구독 정보 저장. 같은 endpoint면 덮어쓴다 (멱등). 화면은 알림을 허용한 기기에서 로그인할 때마다 올린다(`push.js`, 같은 기기에서 계정이 바뀌면 이 계정으로 옮겨 온다) |
| DELETE | `/me/push-subscription` | 구독 해제. 화면은 로그아웃할 때 이 기기의 구독을 지운다 |
| PUT | `/rooms/{id}/alarm` | 공유방 알림 켜기 (`room_alarm` 생성). 이미 있으면 200. **구현**: 새로 켜면 201, 응답 `{roomId, alarm:true}`. **참여 중인 사람만**(403 `NOT_PARTICIPANT`), **아직 열리지 않은(`SCHEDULED`) 방만**(열린 방은 409 `ROOM_ALREADY_OPEN`, 끝난 방은 410 `ROOM_CLOSED`), 없거나 보관 3일이 지난 방은 404. 실제 개방 푸시는 개방 배치가 보낸다(아직 없음). `GET /rooms` 응답의 `alarm`으로 켜짐 상태를 안다 |
| DELETE | `/rooms/{id}/alarm` | 공유방 알림 끄기. **구현**: 204. 켜 둔 적이 없어도 204(멱등), 방이 없으면 404 |

보내는 알림은 아래 네 가지다. 알림을 누르면 앱·웹이 해당 화면(스탠드 창 또는 창문)을 연다.

| 알림 | 시점 | 제목 / 본문 |
|---|---|---|
| 60분 확인 | `RUNNING`이고 `last_check_at + 60분`이 지났을 때 (세션당 `last_check_at`마다 한 번) | 아직 읽고 있어요? / 『책』을 읽은 지 60분이 지났어요. 계속 읽고 있나요? |
| 확인 필요 | `NEEDS_CONFIRM`으로 바뀔 때 한 번 | 확인이 필요해요 / HH:MM에 켠 스탠드가 아직 켜져 있어요 |
| 공유방 개방 | `shared_room.open_at`이 되었을 때, `room_alarm`이 있는 사용자에게 한 번 | 이야기방이 열렸어요 / 방 제목 |
| 가져오기 마감 D-1 | 방이 끝난 지 2일이 지났을 때(보관 3일이 끝나기 하루 전) 한 번. 대상은 그 방에 남아 있고 보관 동의를 했으며 아직 내 서재로 안 가져온 참여자. 대화가 없는 방은 보내지 않는다 (`type` `ROOM_EXPIRE`, `shared_room.expire_notified_at`으로 선점) | 내일 사라져요 / 『방 제목』 대화를 내 서재로 가져오세요. |

### 공유방

| 메서드 | 경로 | 동작 |
|---|---|---|
| POST | `/rooms` | 모닥불 피우기(개설). body `{kind, isbn?, title?, visibility(`INVITE` 초대만(기본) 또는 `PUBLIC` 누구나, 결정 #101), maxParticipants(2~10), openAt (생략하면 지금), hours(1~7), bookId?}`. 개설자는 자동으로 참여자가 된다. 한 사용자가 동시에 열 수 있는 방(`SCHEDULED`·`OPEN`, 시각으로 계산)은 2개(`ROOM_LIMIT_LIVE`), 하루(한국 시간)에 개설할 수 있는 방은 3개(`ROOM_LIMIT_DAILY`, 취소해도 센다: `room_open_log`), 넘으면 409. **구현(`RoomController.create`)**: 201과 마을 게시판과 같은 방 한 줄(`inviteCode` 포함). `kind`는 `SAME`/`OWN`, `maxParticipants`·`hours`는 정수만(아니면 400), `visibility`는 생략(=`INVITE`)·`INVITE`·`PUBLIC`(그 밖은 400 `BAD_VISIBILITY`, 결정 #101), `OWN`이면 `isbn`은 무시하고 비운다. `bookId`는 내 책이어야 하고(없으면 404) `SAME`이면 그 책의 ISBN이 방의 `isbn`과 같아야 한다(400). 방 이름은 최대 100자이고 비우면 자동(`『책』 같이 읽기`는 `bookId` 책의 제목을 쓰고 없으면 `같이 읽기`, 각자 읽기는 `닉네임의 모닥불`). 초대 코드는 서버가 8자리(`I O 0 1` 제외)로 만든다 시간이 다 되면 서버가 방을 `CLOSED`로 바꾼다. `SAME`인데 `isbn`이 없으면 400. `openAt`이 지금보다 앞서면 400 |
| GET | `/rooms/invite/{code}` | 초대 링크 미리보기 (방 이름, 종류, 책, 개설자 닉네임, 현재/최대 인원, 기간). 로그인 전에도 보여 준다. **구현**: `X-User-Id` 없이 열리고(`UserIdFilter` 예외, GET만) 코드는 대소문자를 가리지 않는다. 응답 `{title, kind, isbn, bookTitle, status, ownerNickname, participants, maxParticipants, openAt, closeAt, closedAt}`(방 id·초대 코드·참여자 목록은 없다). 종료된 방은 `status`가 `CLOSED`로 보이고, 없거나(취소 포함) 보관 3일이 지난 방은 404 |
| POST | `/rooms/join` | body `{code, bookId?}`. 정원이 차면 409, 이미 참여 중이면 200 (멱등), 종료된 방이면 410. **구현**: 새로 들어오면 201, 응답은 방 한 줄(게시판과 같은 모양, `inviteCode`는 개설자에게만). 코드는 대소문자·앞뒤 공백을 가리지 않고, 없는(취소 포함) 코드는 404, 비어 있으면 400. 예정(`SCHEDULED`) 방도 들어올 수 있다. 정원 검사는 방 행을 잠가 동시에 와도 넘지 않는다(`ROOM_FULL`). 종료(일찍 끝냄·시간 지남)는 `ROOM_CLOSED` 410. `bookId`는 내 책이어야 하고(404) 같은 책 방이면 방의 `isbn`과 같아야 한다(400, 책은 없어도 된다). 나갔다 다시 들어오면 같은 행을 되살리고 `left_at`·`agreed_at`을 비운다(동의를 다시 받는다). 정원이 찼으면 다시 들어올 수 없다 |
| POST | `/rooms/{id}/stay` | 모닥불(장면) 입장. **구현(결정 #65)**: 201 `{roomId, enteredAt}`(서버 시각). 참여 중(`NOT_PARTICIPANT` 403)이고 보관 동의를 했고(`AGREE_REQUIRED` 403) 열린 방이어야 한다(예정 409 `ROOM_NOT_OPEN`, 종료 410 `ROOM_CLOSED`, 없음 404). 이 사용자의 이전 열린 입장은 시간 없이 지운다(새로고침·다른 방 이동은 시간을 인정하지 않는다) |
| POST | `/rooms/{id}/stay/leave` | 모닥불 퇴장. **구현**: 200 `{roomId, enteredAt, leftAt, minutes, credited}`. `leftAt`은 방 종료 시각(일찍 끝냈으면 그 시각)을 넘지 않는다. 60초 미만이면 행을 지우고 `credited:false, minutes:0`. 열린 입장이 없으면 404 `NO_OPEN_STAY` |
| POST | `/rooms/{id}/close` | 개설자만. `SCHEDULED`는 삭제(취소), `OPEN`은 `CLOSED`로 바꾸고 그날부터 3일 보관. **구현**: 응답 `{id, result(CANCELED/CLOSED), closedAt}`. 개설자가 아니면 403(`NOT_OWNER`), 없으면 404, 이미 끝난 방(일찍 끝냄·시간 지남)은 409(`ROOM_ALREADY_CLOSED`). 취소해도 `room_open_log`는 남는다 |
| DELETE | `/rooms/{id}/participants/me` | 방 나가기. 내 글은 남고 익명("나간 참여자")으로 내려간다. 개설자는 나갈 수 없다(409). **구현**: 204, 개설자 `OWNER_CANNOT_LEAVE` 409, 방이 없거나 참여 중이 아니면(이미 나간 경우 포함) 404. 행은 지우지 않고 `left_at`만 기록한다 |
| POST | `/rooms/{id}/agree` | 보관 동의 기록(`agreed_at`). 동의 전에는 글 목록을 내려주지 않는다 (403). **구현**: 응답 `{roomId, agreedAt}`. 참여 중인 사람만(아니면 403, 나간 사람 포함), 방이 없으면 404, 다시 눌러도 처음 동의한 시각을 그대로 돌려준다. 방이 끝난 뒤(3일 보관 안)에도 참여자는 동의할 수 있다 — 화면은 끝난 방의 [동의하고 가져오기]에서 동의 후 가져오기를 이어서 보낸다 |
| GET | `/rooms/{id}/participants` | **구현(결정 #92)**: 모닥불 참여자 명단. 지금 참여 중인 사람(나 포함, 나간 사람 제외)을 들어온 순으로 `[{publicId, nickname, avatar, bookTitle, owner, mine}]`. `bookTitle`은 입장(개설) 때 고른 책 제목이고 없으면 필드가 없다. 내부 id는 없다(결정 #69). 참여 중이면 보관 동의 전에도 볼 수 있다. 방이 없거나 보관 3일이 지났으면 404, 참여 중이 아니면 403(`NOT_PARTICIPANT`) |
| GET | `/rooms/{id}/messages?after=` | 글 목록. 삭제하지 않은 글은 모두 내려준다(쪽수 잠금은 #43으로 없어졌다). 다른 사람의 진행 퍼센트는 내려주지 않는다. **구현**: `after`는 마지막으로 본 **글 id**(숫자, 아니면 400). 있으면 그 다음 글부터 오래된 순으로 최대 100개, 없으면 가장 최근 100개를 오래된 순으로 준다. 응답 `[{id, publicId, nickname, avatar, content, page, createdAt, mine, left}]`(글쓴이는 `publicId`로만 가리키고 핸들·내부 id는 없다, 결정 #69). 나간 사람의 글은 남고 `publicId`·`avatar`가 없고 `nickname`이 `나간 참여자`, `left`가 true다(다시 들어오면 이름으로 돌아온다). 방이 없거나 보관 3일이 지났으면 404, 참여 중이 아니면 403(`NOT_PARTICIPANT`), 보관 동의 전이면 403(`AGREE_REQUIRED`). 종료된 방도 보관 3일 동안은 읽을 수 있다 |
| POST | `/rooms/{id}/messages` | 글 보내기. body `{content, page?}` (1~300자). 사용자당 3초에 3건·같은 글 30초 연속 금지(#61, 넘으면 429 `TOO_FAST`, 같은 글은 409 `DUPLICATE_MESSAGE`). `OPEN` 방과 내가 참여 중인 방만. **구현**: 201과 글 한 줄(위와 같은 모양). 글자 수는 코드포인트로 세고(이모지 한 글자) 공백만 있거나 없으면 400(`BAD_CONTENT`), 앞뒤 공백은 그대로 둔다. `page`는 같은 책(`SAME`) 방에서만 1~9999 정수이고, 각자 읽기 방에서 주면 400(`PAGE_NOT_ALLOWED`), 범위·형식이 틀리면 400(`BAD_PAGE`). 도배 제한(`ChatRate`)은 **방과 상관없이 사용자당**이고 광장과는 따로 센다: ① 내 글이 3초 안(`created_at > 지금-3초`)에 이미 3건이면 429 `TOO_FAST`(첫 글이 3초 밖으로 나가는 순간 한 자리가 난다) ② 내 **직전 글**과 같고(앞뒤 공백 무시) 30초 안이면 409 `DUPLICATE_MESSAGE`(직전 글이 아니라 그 앞 글과 같은 것은 된다). 동시에 보내도 사용자 잠금으로 한 줄씩 검사해 3건을 넘지 않는다. 검사 순서: 방(404) → 참여(403) → 동의(403) → 상태(`SCHEDULED`는 409 `ROOM_NOT_OPEN`, 종료는 410 `ROOM_CLOSED`) → 내용(400) → 3초 3건(429) → 같은 글(409). 막힌 요청은 저장하지 않아 횟수에도 세지 않는다 |
| GET | `/rooms/{id}/events` | **구현(결정 #143)**: 대화창 알림. 응답은 `text/event-stream`이고 글 목록과 같은 조건(참여 중 + 보관 동의)이어야 연결된다. `event:` `ready`(연결됨)·`message`(새 글)·`people`(참여·나가기)·`closed`(방장이 닫음), `data`는 방 번호뿐이라 글·명단은 기존 조회로 가져간다. 10초마다 주석 `:ping`, 30분 뒤 끝나므로 다시 연결한다. 화면은 열린 방의 대화창이 있는 동안만 연결하고, 글은 `after=마지막 번호-50`으로 겹쳐 물어 번호로 거른다. 연결이 안 되면 3초마다 조회한다 |
| ~~DELETE~~ | ~~`/rooms/{id}/messages/{mid}`~~ | 폐지 (#53). 보낸 글은 삭제·수정하지 않는다 |
| POST | `/rooms/{id}/read` | 마지막으로 읽은 시각(`last_read_at`) 저장. 새 글 별(✦) 계산에 쓴다. **구현**: 응답 `{roomId, lastReadAt}`(서버 시각). 참여 중인 사람만(아니면 403), 방이 없거나 보관 3일이 지났으면 404, 종료된 방도 보관 기간 안에는 된다. 동의 전에도 저장은 되지만 글 목록은 못 본다 |
| GET | `/rooms?status=` | 마을 게시판, 창문 소식. 내가 만들었거나 참여 중(나가지 않은)인 방과 **아직 끝나지 않은 다른 사람의 방**(`joined:false`, 들어가려면 초대 코드, 결정 #97)을 내려준다. 각 방에 `visibility`(INVITE/PUBLIC)가 있고, `inviteCode`는 개설자와 **공개 방(PUBLIC)이면 누구에게나** 준다(코드 없이 입장하게, 결정 #101). 남의 끝난 방은 내려주지 않는다. 응답 `[{id, kind, title, isbn, status, openAt, closeAt, closedAt, deleteAt, participants, maxParticipants, mine, joined, agreed, unread, ownerNickname, inviteCode(개설자에게만)}]`(`unread`: 참여 중이고 마지막으로 읽은 뒤(읽은 적 없으면 처음부터) **다른 사람의** 새 글이 있으면 true = 새 글 별 ✦. 내 글은 별을 만들지 않는다). **`status`는 저장값이 아니라 시각으로 계산**한다(`closedAt`이 있거나 `closeAt`이 지났으면 `CLOSED`, `openAt` 전이면 `SCHEDULED`, 아니면 `OPEN`). 종료 방은 종료 시각(일찍 끝냈으면 `closedAt`)부터 3일 동안만 내려가고 `deleteAt`이 그 시각이다. 순서: 열린 방(최근에 연 것) → 예정 방(곧 열릴 것) → 지난 방(최근에 끝난 것). `status`가 `SCHEDULED·OPEN·CLOSED`가 아니면 400 화면은 방 상태(`status`)와 보관 기한(`deleteAt`)을 이 응답 그대로 쓰고 자기 시계로 바꾸지 않는다. 예정 방이 열릴 때·열린 방이 끝날 때가 되면 이 목록을 다시 받는다(서버가 아직 바꾸지 않았으면 15초 뒤 다시, 2026-11-30) 각 방에 `bookTitle`(같은 책 방의 책 제목, 개설자가 고른 책. 각자 읽기 방은 없음)과 `imported`(내가 내 서재로 가져왔는지)와 `hasMessages`(방에 대화가 한 건이라도 있는지, 결정 #130 — 보관 동의 전에도 알려 줘서 화면이 대화 0건인 끝난 방의 가져오기를 숨긴다)를 준다. 화면은 방 이름에서 책을 짐작하지 않는다 |
| GET | `/rooms/quota` | **구현(2026-11-30)**: 개설 창의 "오늘 개설 N/3 · 동시에 2개까지". `{madeToday(오늘 한국 날짜에 피운 횟수, 취소한 방 포함), maxPerDay:3, live(끝나지 않은 내 방), maxLive:2}`. 막는 것은 `POST /rooms`가 같은 값으로 한다 |
| POST | `/rooms/{id}/import` | **구현(결정 #63)**: body `{bookId?}`(생략 가능). 종료된 방(`CLOSED`)을 참여 중이고 **보관 동의한** 사람이 종료 후 보관 3일 안에만 가져올 수 있다(방이 열려 있으면 409 `ROOM_NOT_CLOSED`, 나간 사람·동의 전은 403, 3일이 지나면 404, 글이 없으면 409 `NOTHING_TO_IMPORT`). 붙일 내 책은 ① 요청의 `bookId`(내 책, 같은 책 방이면 방의 ISBN과 같아야 한다 400 `BOOK_MISMATCH`) ② 입장할 때 고른 책 ③ (같은 책 방) 같은 ISBN의 내 책 — 읽는 중·완독·포기가 나중에 읽을 책보다 먼저 ④ (같은 책 방) 없으면 방을 연 사람의 책 정보로 `LATER` 책을 새로 만든다(응답 `bookCreated:true`). 각자 읽기 방에서 책을 못 정하면 400 `BOOK_REQUIRED`. 새로 가져오면 201, 같은 방을 다시 가져오면 이미 가져온 기록을 200으로 돌려준다(멱등). 응답 `{id, bookId, bookStatus, bookCreated, roomId, roomTitle, kind, openedAt, closedAt, messageCount, importedAt}`(글은 담지 않는다). 아래는 처음 설계 메모다: 스냅샷 생성 (다른 참여자 익명화). 삭제된 글만 빼고 `page`와 함께 저장하며(`room_type`도 스냅샷에 담는다), 책의 공유방 탭은 모든 글을 그대로 내려준다. 내 책(`DONE`·`DROPPED`·`READING`)에 같은 ISBN이 없으면 `status=LATER`(나중에 읽을 책)로 책을 만들어 담는다. `LATER`는 완독 수·달력·해금에 세지 않고, 소파에 올리면 `READING`으로 바뀌며 스냅샷이 따라온다 |

| GET | `/books/{id}/rooms` | 책의 [공유방] 탭. 내 책만(남의 책은 404). 가져온 기록을 최근 것부터 `[{…가져오기 응답과 같은 필드, messages:[{mine, author("나" 또는 "참여자 A"), page, content, createdAt}]}]`로 내려준다. 없으면 `[]`. 나중에 읽을 책(`LATER`)을 `POST /books`로 소파에 올리면(같은 ISBN) 새 책을 만들지 않고 **그 책이 `READING`으로 바뀌어** 공유방 기록이 그대로 따라온다(소파에 이미 읽는 책이 있으면 409 `ALREADY_READING`) |

### 마을 광장

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/plaza/messages?since=` | 최근 24시간 대화. `since`(ISO 시각, 예 `2026-11-18T03:00:00Z`)가 없으면 가장 최근 30개, 있으면 그 이후 글을 오래된 순으로 최대 30개(24시간보다 오래된 `since`는 24시간 전으로 본다). 응답 `[{id, publicId, nickname, avatar, content, createdAt}]`(글쓴이는 `publicId`로만 가리키고 핸들·내부 id는 없다, 결정 #69), 잘못된 `since`는 400. 화면은 `since` 없이 부르고(SSE 연결·재연결 때), 새 글은 `GET /plaza/presence`의 `message` 이벤트로 받는다(결정 #142) |
| GET | `/plaza/presence` | **구현(결정 #91·#94)**: 마을 접속 인원. 로그인 필요. 응답은 `text/event-stream`이고 화면은 마을에 있는 동안 연결을 유지하며, 연결된 동안 마을에 있는 것으로 센다(DB에 저장하지 않는다). 연결한 순간과 누가 오갈 때마다 모두에게 `event: presence`, `data: [{publicId, nickname, avatar}]`(나 포함, 공개 번호 순, 같은 사람의 여러 연결은 한 명)를 보낸다. 10초마다 주석 `:ping`을 보내 끊긴 연결을 빼고, 연결은 30분 뒤 끝나므로 화면이 다시 연결한다. 마을 정원은 두지 않는다(결정 #110). 새 광장 글이 저장되면 같은 연결로 `event: message`, `data: {id, publicId, nickname, avatar, content, createdAt}`(`GET /plaza/messages`의 한 줄과 같다)를 보낸다(결정 #142) |
| POST | `/plaza/presence/leave?c=` | **구현(결정 #112)**: 마을을 떠난다고 알린다. `c`는 화면이 `GET /plaza/presence?c=`로 연결할 때 붙인 연결 이름(영문·숫자·-, 8~64자, 탭마다 다름)이고, 내 그 연결만 바로 닫아 모두에게 새 명단을 보낸다. 없거나 남의 연결이면 아무것도 하지 않는다. 늘 204. 화면은 마을을 나갈 때와 탭을 닫을 때(`pagehide`, `keepalive`) 보낸다 |
| POST | `/plaza/messages` | body `{content}` (1~300자, 공유방 대화와 같다(결정 #93), 앞뒤 공백 제거, 글자는 코드 포인트 기준). 사용자당 3초에 3건·같은 글 30초 연속 금지(#61, 공유방 대화와 같은 `ChatRate`이지만 따로 센다. 같은 사람의 동시 전송은 DB 잠금으로 한 줄로 세운다), 넘으면 429 `TOO_FAST`, 같은 글은 409 `DUPLICATE_MESSAGE`. 성공하면 201과 만든 글 |

### 이웃집 책 추천 API

집은 사용자의 **공개 번호**(`publicId`, 무작위 UUID, 대소문자 무시)로 가리킨다(결정 #69). 번호 모양이 아니거나 없는 번호는 404 `HOUSE_NOT_FOUND`(500이 아니다), 닉네임·내부 id는 주소가 아니다. 전부 로그인(Bearer 토큰) 필요.

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/neighbors/random?limit=` | 친구가 아닌 집에 채울 무작위 이웃(결정 #113). 닉네임을 정한 다른 사람 중 나와 친구를 뺀 `limit`명(많아야 8)을 부를 때마다 새로 섞어 `[{publicId, nickname, avatar}]`. 내부 id는 없다 |
| GET | `/neighbors/{publicId}` | 이웃집 방문. **누구의 집이든 들어간다**(결정 #113, #107의 친구만 방문을 넓힘. 없는 번호 404·내 집 400). 응답 `{publicId, nickname, occupied, mine, book, friend, books}`. `books`는 집 주인이 다 읽은 책 `[{title, author, coverUrl, isbn, finishedAt}]`을 최근에 다 읽은 것부터 28권까지(결정 #115, 책 번호·별점·한줄평은 없다). `friend`는 집 주인과 친구인지(아니면 화면은 추천 대신 친구 요청). `occupied`는 아래 칸에 확인 전 추천이 있는지, `book`은 그 추천을 **내가** 꽂았을 때(`mine`)만 내려가고 남이 꽂은 책은 알려 주지 않는다. 없는 번호는 404(`HOUSE_NOT_FOUND`), 내 집은 400(`OWN_HOUSE`) |
| POST | `/neighbors/{publicId}/recommendation` | 내 책 한 권을 그 집에 꽂는다. **누구의 집이든 된다**(결정 #114, #107의 친구만을 대체). body `{bookId, message?}`(`bookId`는 정수, 아니면 400 `BAD_BOOK_ID`. `message`는 함께 보낼 문구, 앞뒤 공백을 지우고 비면 없음, 2000자를 넘으면 400 `BAD_MESSAGE`, 결정 #135). 201과 `{id, fromNickname(나), book:{isbn,title,author,coverUrl,message}, createdAt}`. 내 책이 아니거나 없으면 404(`BOOK_NOT_FOUND`), **읽는 중(`READING`)·완독(`DONE`)이 아니면 400(`BOOK_NOT_ELIGIBLE`)** — 꽂는 순간의 상태로 다시 검사한다. 그 집에 확인 전 추천이 있으면 409(`HOUSE_OCCUPIED`, 덮어쓰지 않는다). 동시에 여러 명이 꽂아도 한 명만 201이다. 내 책과 기록은 바꾸지 않는다 |
| GET | `/me/recommendation` | 내 집에 도착한 확인 전 추천(친구를 지워도 남는다, #107) `{id, fromNickname, book, createdAt}`. 없으면 204. **보낸 사람은 닉네임(`fromNickname`, 보여 줄 때의 현재 닉네임)으로 밝힌다.** 공개 번호·내부 id는 내려주지 않는다 |
| POST | `/me/recommendation/confirm` | 집 주인이 [확인했어요]. 204. 확인할 추천이 없으면 404(`NO_RECOMMENDATION`). 경로가 내 집이라 집 주인 본인만 확인할 수 있다. 확인만으로 내 책장에 책을 더하지 않고, 칸이 비어 다시 추천받을 수 있다. 화면의 [나중에 읽을 책에 담기]는 먼저 `POST /books`(`status: LATER`, 추천의 제목·저자·ISBN·표지)로 담고 성공하면 이 API를 부른다(결정 #121) |

### 친구 API (결정 #107)

전부 로그인(Bearer 토큰) 필요. 사람과 요청은 **상대의 공개 번호**(`publicId`)로 가리킨다(두 사람 사이 관계는 하나라 요청 id가 따로 없다). 응답에 내부 사용자 id·관계 행 id는 없다. 번호 모양이 틀리거나 없는(또는 활성이 아닌) 사람은 404 `USER_NOT_FOUND`, 나 자신은 400 `SELF_FRIEND`.

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/friends` | `{friends:[{publicId, nickname, avatar, since, saju}], received:[{publicId, nickname, avatar, requestedAt}], sent:[received와 같은 모양]}`. `saju`는 아래 "사주방 API"의 모양이고 없으면 null이다. `friends`는 친구가 된 시각(`since`), 같으면 관계 행 순 — 마을 집 8채의 순서다. 요청은 오래된 순. 접속 상태는 없다(#66). 커서 없이 한 번에 준다(목록 크기의 상한은 사용자 수, 사용자가 수천 명이 되면 커서를 더한다) |
| GET | `/friends/search?nickname=` | **구현(결정 #115)**: 지금 닉네임에 그 글자가 들어간 사람(정확히 같은 이름 먼저, 나 제외, 많아야 10명) `[{publicId, nickname, avatar, relation, saju}]`. `%`·`_`는 글자 그대로. 빈 값·20자 넘으면 400 `BAD_NICKNAME`. 친구 관계는 공개 번호로 이어져 있어 닉네임을 바꿔도 같은 친구다 |
| GET | `/friends/lookup?code=` · `?publicId=` | 6자리 친구 번호(`code`, 대소문자·앞뒤 공백 무관, 결정 #113) 또는 공개 번호로 찾은 사람. `GET /me`에 내 `friendCode`가 있다(가입할 때 DB가 정하고 바뀌지 않는다). 찾은 사람 `{publicId, nickname, avatar, relation, saju}`. `relation`: `NONE`·`FRIEND`·`SENT`(내가 보냄)·`RECEIVED`(상대가 보냄). 닉네임 검색은 없다 |
| POST | `/friends/requests` | body `{publicId}`. 새 요청 201, 이미 보낸 대기 요청이면 200(같은 모양 `{publicId, nickname, avatar, relation:"SENT", saju}`, 새 행 없음). 이미 친구 409 `ALREADY_FRIENDS`, 상대가 먼저 보냄 409 `REQUEST_RECEIVED`(자동 수락 없음, 동시에 서로 보내도 하나만 요청이 된다), 거절·취소·삭제 뒤 24시간은 **두 사람 누구도** 429 `FRIEND_COOLDOWN`(문구는 "지금은 친구 요청을 보낼 수 없어요. 내일 다시 시도해 주세요"로 거절·취소·삭제 중 무엇 때문인지 드러내지 않는다, 결정 #115), 보낸 대기 요청 50개면 409 `TOO_MANY_PENDING`, 요청 만들기는 사용자당 분당 5번·하루 30번(메모리, 서버를 다시 켜면 비워짐) 넘으면 429 `TOO_MANY_FRIEND_REQUESTS`. 같은 사람의 동시 요청은 권고 잠금으로 한 줄로 세운다 |
| POST | `/friends/requests/{publicId}/accept` | 그 사람이 **나에게** 보낸 대기 요청만 수락. 200 `{publicId, nickname, avatar, since, saju}`. 없거나 이미 처리·취소됐으면 404 `REQUEST_NOT_FOUND` |
| POST | `/friends/requests/{publicId}/reject` | 받은 대기 요청 거절. 204. 상대에게 알리지 않는다. 같은 404 |
| DELETE | `/friends/requests/{publicId}` | **내가** 보낸 대기 요청 취소. 204. 같은 404 |
| DELETE | `/friends/{publicId}` | 친구 삭제(어느 쪽이든). 204. 친구가 아니면 404 `FRIEND_NOT_FOUND`. 상대에게 알리지 않고, 이미 받은 이웃 추천과 광장·공유방 기록은 그대로다 |

수락·거절·취소·삭제는 관계 행을 `FOR UPDATE`로 잠근 뒤 다시 확인하므로 수락과 취소가 겹쳐도 하나만 성공한다.

### 사주방 API (결정 #151)

전부 로그인(Bearer 토큰) 필요. 결과는 이벤트 마지막 날 2027-02-28(한국 시간)까지 **모두에게 보인다**.

| 메서드 | 경로 | 동작 |
|---|---|---|
| GET | `/me/saju` | 200 `{saju: {dayElement, lackingElement} \| null}`. 저장한 적이 없으면 null |
| PUT | `/me/saju` | body `{dayElement, lackingElement}`(일간 오행, 부족한 오행). 값은 `WOOD`·`FIRE`·`EARTH`·`METAL`·`WATER`만. 200 `{saju}`, 있으면 덮어쓴다. 모르는 값·빠진 값 400 `BAD_SAJU`. 정해지지 않은 필드는 읽지 않는다 |

`/friends`의 `friends` 줄, `/friends/lookup`, `/friends/search`, 친구 요청·수락 응답에 그 사람의 `saju`(모양은 같고 없으면 null)가 붙는다. 받은·보낸 요청 줄에는 없다. 2027-03-01 00:00(한국 시간, `2027-02-28T15:00:00Z`)부터 `PUT`은 410 `SAJU_CLOSED`, `GET /me/saju`와 사람 응답의 `saju`는 null이다.

## 배치 작업 (`@Scheduled`)

| 주기 | 작업 |
|---|---|
| 1분 | `status='RUNNING' AND last_check_at + 60분 < now()` 이고 아직 안 보낸 세션 → 60분 확인 푸시 |
| 1분 | `status='NEEDS_CONFIRM'`으로 막 바뀐 세션 → 확인 필요 푸시 |
| 1분 | `shared_room.open_at <= now()` 이고 `open_notified_at is null`인 방을 선점(`open_notified_at = now`) → `room_alarm` 사용자 + 개설자에게 개방 푸시. 상태는 `SCHEDULED`→`OPEN`. 열린 지 30분이 넘었거나 이미 끝난 방은 표시만 하고 알리지 않는다. **구현(`RoomOpenService`·`RoomOpenBatch`, 결정 #64)**: 대상 선정과 푸시 전송(`RoomOpenNotifier`, 결정 #126) |
| 1분 | `status<>'CLOSED' AND closed_at is null AND close_at <= now()` → `status='CLOSED'`. **`closed_at`은 채우지 않는다**(일찍 끝낸 방만 가지며 보관 3일은 `closed_at` 없으면 `close_at` 기준). 구현됨(결정 #64) |
| 10분 | `status='RUNNING' AND started_at + 3h < now()` → `NEEDS_CONFIRM` |
| 매일 04:00(한국) | `coalesce(closed_at, close_at) + 3일 <= now()` 공유방 하드 삭제 (일찍 끝낸 방도 끝낸 날부터 3일. 예정 종료일 `close_at` 기준이 아니다). 글·참여자·알림은 외래키로 함께 지워지고 개설 기록·가져온 기록·머문 시간은 남는다. **구현(`RoomPurgeService`·`RoomPurgeBatch`, 결정 #66)** |
| 1시간 | `plaza_message.created_at + 24h < now()` 하드 삭제 |

## 클라이언트 타이머 표시 (웹)

```js
let session = null, offset = 0; // offset = 서버시각 - 폰시각
async function sync() {
  const res = await fetch('/sessions/current').then(r => r.json());
  offset = Date.parse(res.serverNow) - Date.now();
  session = res.session;
  if (session?.status === 'NEEDS_CONFIRM') openConfirmSheet(session);
  renderLamp();
}
const elapsedSec = () => session ? Math.floor((Date.now() + offset - Date.parse(session.startedAt)) / 1000) : 0;
setInterval(() => session && renderTimer(elapsedSec()), 1000);   // 표시만
document.addEventListener('visibilitychange', () => document.visibilityState === 'visible' && sync());
window.addEventListener('pageshow', sync);
sync();
```

## 남은 일 메모 (2026-11-27 정리)

공유방·마을 서버는 개설부터 가져오기·머문 시간·참여자 명단·공개 범위까지, 접속 인원은 SSE까지 구현됐다. 아래는 남은 일과 정하지 않은 점이다.

- **개방 알림 전송**: 개방·종료 배치(`RoomOpenBatch` → `RoomOpenNotifier`, 결정 #64·#126)는 `RoomOpenService`가 `open_notified_at`으로 한 번만 고른 대상에게 `PushDispatcher`로 푸시를 보낸다(`type` `ROOM_OPEN`, `screen` `WINDOW`, `refId` 방 id; 스탠드 알림도 같은 `PushDispatcher`). 전송은 트랜잭션 밖이고, 만료 기기는 지운다. 같은 배치가 가져오기 마감 D-1(`ROOM_EXPIRE`)도 보낸다. `PushSender` 구현 `WebPushSender`가 VAPID 키(환경변수)가 있으면 실제로 보내고 없으면 로그만 남긴다. 화면(결정 #126): 서비스 워커 `sw.js`(사이트 루트, jar의 `static/sw.js`)가 푸시를 받아 알림을 띄운다. 알림 tag는 페이지를 열어 둔 동안의 알림(`app.js notify`)과 맞춰 같은 알림이 두 번 뜨지 않게 한다(`CHECK`→`check`, `CONFIRM`→`confirm`, `ROOM_OPEN`→`room-{refId}`, `ROOM_EXPIRE`→`expire-{refId}`). 알림을 누르면 열려 있는 창에는 메시지로, 없으면 `/#open={screen}`으로 새 창을 열어 `screen`(`LAMP`→스탠드 창, `WINDOW`→창문)을 연다. 구독은 `push.js`가 알림을 허용한 기기에서 로그인할 때(그리고 방금 허용했을 때) 올린다. 구독이 올라간 동안 화면은 스탠드 알림(`CHECK`·`CONFIRM`)을 따로 띄우지 않는다 — 판단은 서버 하나다(결정 #127).
- **마을 정원**: 접속 인원(`GET /plaza/presence`, 결정 #91·#94)은 세기만 하고 정원으로 막지 않는다(결정 #110). 서버를 여러 대로 늘릴 때 명단 공유는 아직 없다.
- **만들지 않기로 한 것**: 가져오기 마감 D-1 알림·자동 가져오기, 이웃 접속 상태.
- **알아 둘 동작**: 방을 지우는 배치(결정 #66)에서 글·참여자·알림은 `ON DELETE CASCADE`로 함께 지워지고 `room_open_log`·`book_room_archive`·`camp_stay`는 남는다. 퇴장을 못 부른 모닥불 입장 행은 다음 입장 때 지워진다(사용자당 하나).
- **정하지 않은 것**: `app_user`를 지울 때 글을 지울지 익명으로 남길지(지금은 `ON DELETE CASCADE`). 가져온 기록을 지우는 API(가져오기 취소)는 없다.
- **테스트 요령**: `ApiTestBase`가 `TestClock`(기준 `2026-11-17T03:00:00Z`)과 `truncate app_user ... cascade`를 쓰므로 `app_user`에서 외래키로 이어진 새 테이블은 자동으로 비워진다. 방은 `RoomOpenTest`·`RoomJoinTest`·`RoomChatTest`·`RoomImportTest`의 `open(...)`·`roomWith(...)`처럼 API로 열면 규칙이 그대로 지켜진다. 글은 도배 제한(3초 3건) 때문에 `clock.advance`로 시각을 옮겨 가며 보낸다.
