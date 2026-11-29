# 쪽수 책갈피 편지 구현 계획

작성일: 2026-11-29. 가계획: [2026-11-29-bookmark-letter-plan.md](2026-11-29-bookmark-letter-plan.md) — 확정 결정 3개(열림을 보낸 사람에게 알리지 않음, [나중에 읽을 책에 담기]는 편지 없는 추천에도, 판본 환산은 올림). 새 결정 번호 **#108**(main 최신 #107 다음).

원칙(ponytail): 확정 결정과 안전장치(열리기 전 내용 비공개, 친구만, 내부 id 비노출, 노란 별만)는 그대로 두고, 이미 있는 표·함수·별 경로를 다시 쓴다.

## 코드에서 확인한 사실

- 추천 행 `neighbor_recommendation`은 서지만 복사한다. `confirm`은 `confirmed_at`만 찍고 칸을 비운다(`NeighborService.confirm`). 받은 사람 책과의 고리가 없다.
- 공유방 가져오기에 같은 일을 하는 함수가 이미 있다: `RoomArchiveRepository.myBookByIsbn`(읽는 중·완독·포기를 나중에 읽을 책보다 먼저), `insertLaterBook`(LATER 책 만들기).
- 검색으로 같은 ISBN 책을 소파에 올리면 `BookService`가 LATER 책을 **같은 id로** 읽는 중으로 바꾼다(`promoteLater`). 그래서 담아 둔 책에 이은 편지는 소파에 올려도 따라간다.
- 책을 지우는 API는 없다(`delete from book` 없음). `recipient_book_id`의 `ON DELETE SET NULL`은 안전장치일 뿐이다.
- 가구 노란 별은 창문 하나뿐이다(`render.js`의 `winNew`). 새 3D 표시를 만들지 않고 이 경로에 합친다.
- 받은 추천 카드는 책장 창(`room-panels.js:183` → `neighbor.js incomingGiftHtml`)에 보인다.
- 책장 백업(#106)의 제외 목록에 이미 "이웃 추천"이 있다. 편지는 추천의 일부라 따로 빼는 코드가 필요 없다(문구만 "이웃 추천·책갈피 편지").

## 가계획과 달라진 점

| 가계획 | 구현 | 이유 |
|---|---|---|
| `GET /books`·`GET /books/{id}` 응답에 `letter` | 새 `GET /me/letters` 하나로 내 책에 이어진 편지를 한 번에 준다. 화면은 `loadBooks` 때 함께 받아 책 id로 붙인다 | `BookResponse`·`BookService.view` 6곳을 건드리지 않는다. 편지 규칙이 `neighbor` 패키지 한 곳에 모인다 |
| `POST /me/recommendation/shelve`는 "담기"만, 멱등 | **담기 + 확인을 한 번에**(칸도 비운다). 다시 보내면 확인 때처럼 404 `NO_RECOMMENDATION` | 담은 뒤 따로 [확인했어요]를 누를 이유가 없다. 기존 confirm과 같은 모양이라 화면이 단순하다 |
| [확인했어요]만 누르면 편지는? (가계획에 없음) | 편지가 있는 카드에서는 [확인했어요] 위에 "담지 않고 확인하면 편지를 열 수 없어요"를 보인다. 서버 동작은 그대로 | 고리 없이 확인한 추천은 다시 열 길이 없다. 알고 고르게 한다 |
| 책 카드·책장 가구 별 | **창문 별**(`winNew`)에 "열렸는데 안 읽은 편지"를 더하고, 창문 소식 창 맨 위에 "책갈피 편지가 열렸어요 · 『책』 [읽기]"를 보인다. 책 상세(소파·책장)에도 편지 줄 | 가구 별은 창문만 쓰는 지금 규칙(알림은 노란 별, 가구 고정)을 넓히지 않는다 |
| 편지 읽음 `POST /books/{id}/letter/read` | `POST /me/letters/{id}/read` (id = 추천 id, 이미 `RecommendationResponse.id`로 내려가는 값) | 편지가 추천 행에 있으니 그 id로 가리킨다 |
| 처음 열린 순간 `letter_opened_at` | `GET /me/letters`가 한 문장 UPDATE로 "쪽수 도달 && opened_at null"인 행에 찍고 돌려준다 | 쪽수를 올리는 경로(쪽수 입력·스탠드 종료·직접 기록·완독)가 여럿이라, 각각에 훅을 거는 대신 읽을 때 한 곳에서 판정한다 |

## 데이터

`V22__bookmark_letter.sql`:

```sql
ALTER TABLE neighbor_recommendation
  ADD COLUMN letter             text CHECK (letter IS NULL OR length(letter) BETWEEN 1 AND 300),
  ADD COLUMN letter_page        integer CHECK (letter_page IS NULL OR letter_page BETWEEN 1 AND 9999),
  ADD COLUMN letter_total_pages integer,   -- 보낸 책의 전체 쪽수(없으면 null, 환산 안 함)
  ADD COLUMN recipient_book_id  bigint REFERENCES book(id) ON DELETE SET NULL,
  ADD COLUMN letter_opened_at   timestamptz,
  ADD COLUMN letter_read_at     timestamptz,
  ADD CONSTRAINT letter_with_page CHECK ((letter IS NULL) = (letter_page IS NULL));
CREATE INDEX neighbor_recommendation_recipient_book ON neighbor_recommendation(recipient_book_id) WHERE recipient_book_id IS NOT NULL;
```

## 서버 (`neighbor` 패키지에 더한다, 새 패키지 없음)

- `RecommendRequest`: `letter`, `letterPage` 필드 추가(`RequestJson`으로 읽음).
- `NeighborService.recommend`:
  - 둘 다 없으면 지금과 같다. 하나만 있으면 400 `BAD_LETTER`.
  - `letter`: 앞뒤 공백을 뺀 뒤 1~300자(코드 포인트, Postgres와 같게). 아니면 400 `BAD_LETTER`.
  - `letterPage`: 정수 1~(보낸 책 `total_pages`, 없으면 9999). 아니면 400 `BAD_LETTER_PAGE`.
  - `letter_total_pages` = 보낸 책 `total_pages`. `findOwnedBook`이 `total_pages`도 읽게 한다.
  - 친구 확인·`FOR SHARE` 잠금·칸 한 권 규칙은 지금 경로 그대로.
- `GET /me/recommendation`(`mine`): 응답에 `letterPage`(없으면 null)만 더한다. **내용은 넣지 않는다.**
- `POST /me/recommendation/shelve`(새, `@Transactional`):
  1. 내 확인 전 추천을 `FOR UPDATE`로 잡는다(없으면 404 `NO_RECOMMENDATION`).
  2. ISBN이 있으면 `myBookByIsbn`, 없거나 못 찾으면 `insertLaterBook`(서지 + `total_pages = letter_total_pages`). 두 함수는 `RoomArchiveRepository`에 있으니 같은 SQL을 다시 쓰지 않고 **`RoomArchiveRepository`를 주입해 재사용**한다.
  3. `recipient_book_id`·`confirmed_at`을 한 UPDATE로 찍는다.
  4. 200 `{bookId, created}`.
- `GET /me/letters`(새, `@Transactional`): 내 책(`book.user_id = me`)에 이어진 편지 행만.
  - 환산 쪽수 `eff` = 두 전체 쪽수가 다 있고 다르면 `ceil(letter_page * b.total_pages / letter_total_pages)`를 `[1, b.total_pages]`로 자른 값, 아니면 `letter_page`.
  - 먼저 `UPDATE … SET letter_opened_at = now WHERE … AND letter_opened_at IS NULL AND b.current_page >= eff`.
  - 그다음 `[{id, bookId, fromNickname, page: eff, sentPage: letter_page, opened, read, content(opened일 때만)}]`. 정렬은 id.
  - 보낸 사람은 이 경로로 아무것도 보지 못한다(조건이 내 책). **열림 여부를 보낸 사람에게 주는 응답은 어디에도 없다**(확정 결정 1).
- `POST /me/letters/{id}/read`(새): `to_user = me AND recipient_book_id IS NOT NULL AND letter_opened_at IS NOT NULL`인 행만 `letter_read_at`을 찍는다. 아니면 404 `LETTER_NOT_FOUND`(남의 편지·잠긴 편지 구별 없이). 204.
- 친구 삭제 뒤에도 위 세 경로는 친구 검사를 하지 않는다(받은 것은 남는다, #107).

## 화면

- `neighbor.js` 추천 시트(서버 연결 모드만): 지금은 책을 누르면 바로 꽂힌다. 책을 누르면 그 책 카드가 펼쳐지고 `<details>` [책갈피 편지 끼우기](쪽수 숫자칸·300자 `textarea`·남은 글자) + [꽂기]. 편지 칸을 비우면 지금과 같다. 체험판은 지금 그대로.
- `neighbor-server.js`: 추천 요청에 `letter`·`letterPage` 실음. `/me/recommendation`의 `letterPage`를 `S.recommendations.me.letterPage`로.
- `incomingGiftHtml`(받은 카드): 편지가 있으면 "📖 {page}쪽에 열리는 편지가 끼워져 있어요". 버튼 [나중에 읽을 책에 담기](primary, 서버 모드)·[확인했어요]. 편지가 있으면 [확인했어요] 위에 "담지 않고 확인하면 편지를 열 수 없어요".
- `books.js`: `LETTERS`(메모리, `S`·localStorage에 넣지 않는다 — 열리기 전 내용이 없고 서버가 기준이라 이관도 필요 없다). `loadBooks`가 `/me/letters`도 받는다. `letterOf(bookId)`, `letterNew()`(열렸고 안 읽음).
- `render.js winNew`에 `|| letterNew()`. 창문 소식 창 맨 위 줄 "책갈피 편지가 열렸어요 · 『책』 [읽기]"([읽기]는 그 책 상세를 연다 — 소파 책이면 소파 창, 아니면 책장 상세).
- 책 상세(소파 `room-panels`의 읽는 책, 책장 책 상세): 편지 줄 하나 — 잠김 "📖 {nick}님의 편지 · {page}쪽에서 열려요 (지금 {cur}쪽)", 열림 "{nick}님이 {sentPage}쪽에 끼워 둔 편지" + 내용(`esc`) + 안 읽었으면 ✦. 상세를 열면 `/me/letters/{id}/read`를 보내 별을 끈다.
- 쪽수 저장·스탠드 종료·직접 기록 뒤 화면은 이미 `loadBooks`나 책 갱신을 한다. 편지 열림은 `loadBooks` 때 다시 받는 것으로 충분하고, 쪽수만 바뀌는 경로(`flushBookSave`)에는 `loadLetters()` 한 줄을 더한다(구현 때 실제 경로를 확인).

## 테스트

- 서버 `LetterTest`(ApiTestBase):
  1. 친구 A→B 추천+편지(120쪽/300) → B `/me/recommendation`에 `letterPage:120`이고 **내용 문자열이 응답 어디에도 없음**.
  2. B `shelve` → LATER 책 생성(`total_pages` 300), 칸 비움, 다시 `shelve` 404.
  3. `/me/letters` 잠김(내용 없음) → B 쪽수 120으로 PATCH → 열림·내용 → 쪽수 50으로 내려도 열린 채.
  4. 판본 환산: B가 같은 ISBN 책(전체 320쪽)을 이미 가짐 → shelve가 그 책에 잇고 `page`=ceil(120×320/300)=128, 127쪽엔 잠김·128쪽엔 열림.
  5. 친구 삭제 뒤에도 B의 편지 열림·읽음 가능. A에게는 열림 여부를 주는 경로가 없음(A의 `/me/letters` 비어 있음, `GET /neighbors/B`에 열림 필드 없음).
  6. 검증: 편지만/쪽수만 400, 301자 400, 0쪽·전체 쪽 초과 400, 친구 아님 403(기존), 남의 편지 read 404, 잠긴 편지 read 404.
  7. 회귀: 편지 없는 추천·확인은 지금과 같은 응답(기존 `NeighborTest` 통과).
- 화면 `tests/scenarios.test.js` + `tests/load.js` 가짜 서버: 편지 끼워 꽂기 요청 본문, 받은 카드의 편지 줄·담기 → 책장 LATER, 쪽수 도달 뒤 창문 별·소식 줄·상세 내용·읽으면 별 꺼짐, HTML처럼 보이는 편지가 글자로 보임.
- e2e 창 모양(360px 폰 포함): 편지 상자를 편 추천 시트, 편지 있는 받은 카드, 편지 줄이 있는 책 상세.
- `npm run verify`, `backend/gradlew test`(이 PC는 임시 Docker DB + `TEST_DATABASE_URL`), `npm run e2e`, 운영 배포 뒤 두 계정 실제 흐름.

## 문서

DECISIONS #108(확정 3개와 "담기=확인", 창문 별 재사용, `/me/letters`), DATA_API(추천 body·`/me/recommendation` 필드·새 3경로·V22 열), SPEC·FEATURE_DEFINITION(이웃 추천 항목)·FEATURE_GUIDE("친구에게 쪽수 편지를 남기고 싶어요"), README 진행 상태, 백업 제외 문구, `frontend/EDITING.md`(편지 상자 위치).

## 검토 반영 (2026-11-29, 에이전트 검토 NEEDS CHANGES → 아래로 고침 → 재검토 **PASS**)

위 본문보다 이 절이 우선한다.

1. **환산 올림은 정수 산술로.** 세 값이 모두 `integer`라 `ceil(a*b/c)`는 내림이 된다. `(letter_page * b.total_pages + letter_total_pages - 1) / letter_total_pages`를 `[1, b.total_pages]`로 자른다. 테스트 4는 가계획 예시로 바꾼다: 보낸 책 320쪽 중 120쪽 → 받은 책 300쪽 = **113**(112쪽 잠김, 113쪽 열림).
2. **"쪽수를 내려도 열린 채" 테스트:** `BookService.patch`는 현재 쪽을 내리지 않는다. 대신 열린 뒤 `totalPages`를 크게 PATCH해 `eff`가 현재 쪽보다 커져도 열린 채인지 본다.
3. **[소파에 올리기] 서버 경로(기존 결함, 함께 고친다).** 서버 모드에서 책장의 [소파에 올리기](`room-actions.js:133-158`)는 서버를 부르지 않고 화면에만 새 책을 만든다. 그래서 서버의 LATER 책이 읽는 중이 되지 않고, ISBN 없는 책은 `promoteLater`(ISBN으로 찾음)도 못 탄다 → 편지가 0쪽 LATER 책에 묶여 영영 안 열린다.
   - 서버: `POST /books`에 선택 `laterBookId`. 내가 가진 LATER 책이면 그 책을 같은 id로 읽는 중으로 바꾼다(`promoteLater` 재사용, ISBN 불필요).
   - 화면: 서버 모드 `laterToSofa`가 이 요청을 보낸다. jsdom 시나리오 추가. 가짜 서버 `POST /books`(load.js)도 LATER 책을 올리도록 맞춘다.
   - DECISIONS #108에 "기존 결함 함께 수정"으로 적는다.
   - 오류: `laterBookId`가 없는 책·남의 책·LATER가 아닌 책이면 404 `NOT_FOUND`(`BookService.owned`와 같다). 이미 소파에 책이 있으면 `BookService.create`의 기존 `DuplicateKeyException` → 409 `ALREADY_READING` 경로가 막도록, 올리기를 **같은 try 블록 안에서** 한다. DATA_API `POST /books`에 `laterBookId`를 적는다.
   - 화면은 새 요청 경로를 만들지 않고 `serverAddBook`(또는 `laterBookId`만 더 싣는 작은 변형)을 불러 기존 중복 방지·토스트·`S.reading` 갱신을 그대로 쓴다.
4. **쪽수가 바뀔 때마다 편지 갱신.** `loadBooks`는 로그인·시작·공유방 가져오기 때만 돈다. `loadLetters()`를 `flushBookSave` PATCH 성공 뒤(books.js:92), `serverAddNote` 뒤(books.js:105), `serverStop` 뒤(sessions.js:110)에 부른다. 직접 기록·완독은 현재 쪽을 올리지 않아 필요 없다. 담기(shelve) 뒤에는 `loadBooks()`도 부른다.
5. **`/me/letters` 실패가 로그인을 막지 않게.** `loadBooks`의 `Promise.all` 안에 넣지 않고 따로 `loadLetters().catch(()=>{})`. 가짜 서버에 경로를 더하고, 가짜 confirm이 추천을 지우므로 편지는 따로 보관한다.
6. **`letter_total_pages`는 편지가 없어도 항상 저장**(보낸 책 `total_pages`). 편지 없는 담기(확정 결정 2)도 쪽수를 잃지 않는다. 열 이름은 그대로 두되 의미는 "보낸 책 전체 쪽수".
7. **포기한 책에 묶이지 않게.** `myBookByIsbn`이 DROPPED를 고르면 같은 ISBN의 LATER 책(`BookRepository.findLaterByIsbn`)을 쓰고, 없으면 `insertLaterBook`. READING·DONE은 그대로 그 책.
8. 작은 것:
   - `/me/letters`는 `book.user_id = me AND r.to_user = me` 둘 다 건다.
   - `letter_opened_at`·`letter_read_at`·`confirmed_at`은 `clock.instant()`를 바인딩한다(SQL `now()` 금지, TestClock).
   - 화면은 열렸고 안 읽은 편지일 때만 `/read`를 보낸다.
   - 편지는 앞뒤 공백을 뺀 값을 저장한다.
   - `letterNew()`는 체험판(서버 없음)에서 false.
9. **놓일 자리:**
   - 소파 창: 진행 카드 뒤(`room-panels.js:47`), "오늘 읽은 부분 남기기" 앞.
   - 책장 상세: 머리 줄 뒤(`room-panels.js:173`), [소파에 올리기] 앞(LATER 책은 탭이 공유방뿐이라 탭 안에 넣지 않는다).
   - 창문 소식 줄: `friendsButtonHtml()` 뒤(`room-panels.js:270`).
   - `winNew`(render.js:40)에 `|| letterNew()`.
10. **추가 테스트:**
    - ISBN 없는 추천 담기 → 책장 [소파에 올리기](서버 모드) → 쪽수 도달 → 열림.
    - 편지 없는 담기도 LATER 책에 `total_pages`가 들어간다.
    - 113/112 올림 경계.
    - 보낸 사람의 `GET /neighbors/B`가 담기 뒤와 확인 뒤에 같은 모양이다(열림·담기 여부가 새지 않음).

검토에서 확인된 것: 열리기 전 내용·열림 여부가 새는 경로 없음(`/neighbors/{id}`는 미확인 추천만, 백업은 book·메모·기록만 읽음, `/me/recommendation`은 `letterPage`만). shelve의 `FOR UPDATE`로 동시 confirm·두 번째 shelve는 404, 새 추천은 `ON CONFLICT`로 기다린 뒤 넣거나 409. `GET /me/letters` 안의 UPDATE는 멱등.

## 뺀 것

- 답장 편지, 한 책에 여러 장, 친구 아닌 사람에게 편지, 체험판 편지: 가계획대로 후속.
- 편지 수정·삭제: 공유방 글처럼 보낸 뒤 고치지 않는다.
