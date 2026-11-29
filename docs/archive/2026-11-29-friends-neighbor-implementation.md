# 친구 목록·친구 이웃집 구현 계획

작성일: 2026-11-29. 가계획: [2026-11-27-friends-neighbor-plan.md](2026-11-27-friends-neighbor-plan.md). 스토리: [2026-11-29-friends-neighbor-prd.json](2026-11-29-friends-neighbor-prd.json).
새 결정 번호는 **#107**이다(main에 #106 책장 백업이 이미 있다).

원칙: 가장 작은 올바른 구조. 이미 있는 코드·패턴을 다시 쓴다. 신뢰 경계 검증·권한·동시성·데이터 손실 방지·접근성은 줄이지 않는다.

## 1. 지금 코드에서 확인한 것

| 위치 | 지금 동작 | 이번에 쓰는 법 |
|---|---|---|
| `neighbor/NeighborService.house()` | 공개 번호 모양 검사 → `findHouse`(ACTIVE) → 없으면 404 `HOUSE_NOT_FOUND`, 내 집이면 400 `OWN_HOUSE` | 이 뒤에 **친구 확인**을 더한다(403 `FRIEND_REQUIRED`). 방문·추천이 같은 함수를 지나므로 한 곳만 고친다 |
| `NeighborService.recommend` | `@Transactional`, 부분 유니크 인덱스로 집마다 확인 전 한 권 | 같은 트랜잭션에서 친구 행을 `FOR SHARE`로 잠근 뒤 넣는다(삭제와 순서가 정해짐) |
| `/me/recommendation`, `/me/recommendation/confirm` | 집 주인 본인 경로 | **바꾸지 않는다** → 친구를 지워도 이미 받은 추천은 그대로 보이고 확인된다 |
| `common/IpWindowLimit` | 문자열 키별 창 안 횟수 세기(메모리, `synchronized`) | 키를 IP 대신 **요청자 공개 번호**로 써서 요청 생성 제한(분당 5·하루 30)에 그대로 쓴다. 공개 번호는 사람마다 무작위라 테스트마다 DB를 비워도 이전 테스트의 숫자가 섞이지 않는다 |
| `common/ChatRate` | 채팅 전용 규칙 | 쓰지 않는다(모양이 다르다) |
| `user/UserRepository.lock` | `select … for update` | **쓰지 않는다**(8절: 외래 키 `KEY SHARE`와 교착). 대신 `PlazaRepository`·`RoomMessageRepository`의 권고 잠금 방식을 쓴다 |
| `V20__recovery_code.sql`가 최신 | — | 새 마이그레이션 **`V21__friendship.sql`** |
| `frontend/js/neighbor-server.js` | `pickNeighborHouses`가 `GET /plaza/messages` 글쓴이를 무작위로 8집에 넣는다. `serverVisitNeighbor(id)`는 슬롯 id로 찾는다. 추천 캐시 `S.recommendations[슬롯id]` | 명단을 `GET /friends`에서 받는다. 방문은 **공개 번호로** 하는 `serverVisitHouse(pid)` 하나로 모은다. 서버 연결 모드의 캐시 키는 공개 번호 |
| `frontend/js/neighbor.js` | `enterNeighborHouse(id)`가 `NEIGHBORS`에서 찾고, `leaveNeighbor`가 그 집 앞에 선다 | 방문 대상 객체(`NB_GUEST`)를 따로 둬 9번째 친구처럼 지도에 집이 없는 사람도 들어간다. 집이 없으면 마을 시작점으로 나온다 |
| `tests/load.js` `fakeServer` | `/neighbors/…`, `/me/recommendation` 흉내 | `/friends…` 경로와 친구 확인(403)을 더한다 |
| 계정 삭제 | 기능 없음. `app_user.status`는 늘 `ACTIVE` | 외래 키 `ON DELETE CASCADE`로 행이 지워지면 관계도 지운다. 목록·찾기는 `status='ACTIVE'`만 |

## 2. 데이터 (V21)

```sql
CREATE TABLE friendship (
    id           bigserial PRIMARY KEY,
    user_lo      bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    user_hi      bigint NOT NULL REFERENCES app_user(id) ON DELETE CASCADE,
    requester    bigint NOT NULL,                 -- 마지막 요청을 보낸 사람(user_lo 또는 user_hi)
    status       varchar(10) NOT NULL CHECK (status IN ('PENDING','ACCEPTED','ENDED')),
    requested_at timestamptz NOT NULL,
    accepted_at  timestamptz,
    ended_at     timestamptz,                     -- 거절·취소·삭제한 시각(재요청 대기 계산)
    CHECK (user_lo < user_hi),
    CHECK (requester IN (user_lo, user_hi)),
    CHECK (status <> 'ACCEPTED' OR accepted_at IS NOT NULL),
    CHECK (status <> 'ENDED' OR ended_at IS NOT NULL),
    UNIQUE (user_lo, user_hi)
);
CREATE INDEX friendship_hi ON friendship(user_hi);   -- (user_lo, …)는 유일 제약 인덱스가 맡는다
```

- **두 사람 사이에 행은 하나**(정렬한 쌍 유일). 거절·취소·삭제는 행을 지우지 않고 `ENDED`로 바꿔 재요청 대기 시각을 남긴다. 다시 요청하면 같은 행을 `PENDING`으로 되살린다(이력 표는 만들지 않는다).
- 거절·취소·삭제를 상태 하나(`ENDED`)로 묶는다. 화면과 규칙(24시간 대기)이 셋을 구분하지 않기 때문이다.

## 3. API (`friend` 패키지, 모두 Bearer 로그인 필요)

요청을 가리키는 것도 **상대의 공개 번호**다. 두 사람 사이 행이 하나뿐이라 공개 번호로 정확히 하나를 가리키고, 화면은 이미 공개 번호를 들고 있다. 관계 행 id·내부 사용자 id는 응답에 넣지 않는다.

| 메서드 | 경로 | 응답·오류 |
|---|---|---|
| GET | `/friends` | 200 `{friends:[{publicId,nickname,avatar,since}], received:[{publicId,nickname,avatar,requestedAt}], sent:[…같은 모양]}`. 친구는 `accepted_at, id` 순(마을 집 순서), 요청은 오래된 순 |
| GET | `/friends/lookup?publicId=` | 200 `{publicId,nickname,avatar,relation}` (`NONE`·`FRIEND`·`SENT`·`RECEIVED`). 번호 모양이 틀리거나 없는 사람 404 `USER_NOT_FOUND`, 나 자신 400 `SELF_FRIEND` |
| POST | `/friends/requests` `{publicId}` | 201 `{publicId,nickname,avatar,relation:"SENT"}`. 이미 보낸 대기 요청이면 200 같은 모양(중복 행 없음). 404 `USER_NOT_FOUND`, 400 `SELF_FRIEND`, 409 `ALREADY_FRIENDS`, 409 `REQUEST_RECEIVED`("상대가 먼저 요청했어요. 받은 요청에서 수락해 주세요"), 429 `FRIEND_COOLDOWN`(거절·취소·삭제 뒤 24시간), 409 `TOO_MANY_PENDING`(보낸 대기 50개), 429 `TOO_MANY_FRIEND_REQUESTS`(분당 5·하루 30) |
| POST | `/friends/requests/{publicId}/accept` | 그 사람이 나에게 보낸 대기 요청만. 200 친구 한 줄. 없으면(이미 처리·취소됨) 404 `REQUEST_NOT_FOUND` "이미 처리된 요청이에요" |
| POST | `/friends/requests/{publicId}/reject` | 204. 같은 404 |
| DELETE | `/friends/requests/{publicId}` | 내가 그 사람에게 보낸 대기 요청 취소. 204. 같은 404 |
| DELETE | `/friends/{publicId}` | 친구 삭제. 204. 친구가 아니면 404 `FRIEND_NOT_FOUND` |
| (바뀜) GET | `/neighbors/{publicId}` | 404·400은 그대로. **친구가 아니면 403 `FRIEND_REQUIRED`** "친구의 집에만 들어갈 수 있어요" |
| (바뀜) POST | `/neighbors/{publicId}/recommendation` | 위와 같은 순서로 검사한 뒤 책 검사. 친구 행을 `FOR SHARE`로 잠근 채 넣는다 |

검사 순서: 번호 모양·존재(404) → 나 자신(400) → 관계 상태. 모든 쓰기는 `@Transactional`.

### 동시성

- **요청 보내기**: ① 요청자 권고 잠금 `pg_advisory_xact_lock(9_000_000_000 + 요청자 id)`(8절 검토 반영: `app_user FOR UPDATE`는 외래 키 `KEY SHARE`와 교착) → 내 보낸 대기 수 세기가 내 다른 요청과 겹치지 않는다. ② 쌍 행을 `SELECT … FOR UPDATE`. 없으면 `INSERT … ON CONFLICT (user_lo,user_hi) DO NOTHING RETURNING`; 넣지 못했으면(상대가 동시에 넣었다) 다시 `FOR UPDATE`로 읽는다. 교차 요청(A→B와 B→A 동시)은 하나만 `PENDING`이 되고 다른 쪽은 409 `REQUEST_RECEIVED`(자동 수락 없음).
- **수락·거절·취소·삭제**: 쌍 행 `FOR UPDATE` 뒤 상태·당사자를 다시 확인하고 바꾼다. 수락과 취소가 겹치면 먼저 잠근 쪽만 성공하고 다른 쪽은 404.
- **삭제 ↔ 추천**: 추천은 `select 1 from friendship where user_lo=? and user_hi=? and status='ACCEPTED' for share`. 삭제(`UPDATE`)가 먼저 커밋되면 추천은 바뀐 행을 다시 보고 0행 → 403. 추천이 먼저면 삭제가 기다렸다가 진행하고, 들어간 추천은 남는다.
- 요청 횟수 제한은 메모리(`IpWindowLimit`, 공개 번호 키)라 서버를 다시 켜면 비워진다(다른 제한과 같다). 검증(번호·관계·대기·한도)을 통과해 실제로 요청을 만들려던 때만 센다. 한도에 막힌 시도는 다시 세지 않는다.

## 4. 화면

새 파일 `frontend/js/friends.js`(`neighbor-server.js` 뒤, `app.js` 앞). 서버 연결 모드에서만 보인다. 체험판(서버 없음)은 지금 그대로다.

- **진입점**: 창문 패널(내 방)과 게시판 패널(마을)에 `[친구]` 버튼. 받은 요청이 있으면 버튼에 노란 별 `✦`(`vstar`)과 창문 가구의 노란 별(`newMarkWin`). 숫자·빨간 점 없음. 접속 상태 표시 없음(#66).
- **친구 창**(`panelOpen='friends'`, 가운데 모달): 탭 `친구`·`받은 요청`·`보낸 요청`·`친구 추가`.
  - 친구: 닉네임(아바타 색 점) + `[집 방문]`, `<details>더보기</details>` 안에 `[친구 삭제]` → 창 안 확인 카드 "친구 목록에서 삭제할까요? 서로의 집 방문과 새 책 추천이 중단돼요." `[삭제]`/`[취소]`. 비었으면 가계획 문구와 `[친구 추가]`.
  - 받은 요청: `[수락]` `[거절]`. 보낸 요청: "요청 보냄" + `[취소]`.
  - 친구 추가: 내 친구 번호(공개 번호)와 `[내 친구 번호 복사]`, 입력칸(라벨 "친구 번호", 안내 "친구가 알려 준 번호를 붙여 넣어 주세요. 계정 복구 코드는 입력하지 마세요.") + `[찾기]` → 닉네임 확인 카드 + `[친구 요청 보내기]`. 아래에 **최근 광장·모닥불에서 만난 사람**(`S.plaza`의 publicId, 참여 중인 모닥불 `parts`의 publicId, 나·이미 친구·나간 참여자 제외) 각각 `[친구 요청]`.
  - 불러오기 실패: "친구 목록을 불러오지 못했어요" + `[다시 시도]`(0명으로 보이지 않는다).
- **불러오는 때**: 로그인 직후, 창 열 때, 화면으로 돌아올 때(visibilitychange), 요청·수락·거절·취소·삭제 성공 뒤. 열린 창 폴링 없음.
- **마을 집 8채**: `refreshNeighborHouses`가 `GET /friends` 결과(서버 순서)의 앞 8명을 집에 둔다. 무작위 제거. 친구가 없는 집은 "빈 집"이고 누르면 친구 창을 연다. 명단 실패면 빈 집을 누를 때 "친구 목록을 불러오지 못했어요"와 다시 불러오기. 마을에 있는 동안 집 주인을 바꾸지 않고, 친구가 바뀌면(수락·삭제) 다음 입장 때 다시 받는다. 지운 친구의 집은 바로 "방문 불가"(`pid` 비움).
- **목록에서 방문**: `visitFriend(pid)` — 마을이면 바로, 내 방이면 `enterVillage()` 뒤 그 사람 집으로. 지도 집 클릭과 같은 `serverVisitHouse(pid)`를 지난다(서버가 403·404 판단). 9번째 이후 친구도 집 슬롯을 바꾸지 않고 들어간다.
- **방문 중 삭제**: 추천 요청이 403이면 창을 닫고 안내 뒤 마을로 돌아간다(`leaveNeighbor`). 방문 진입이 403이면 들어가지 않는다.
- **캐시**: 서버 연결 모드에서 방문 집의 추천 캐시 키는 공개 번호. 로그인(계정 전환·복구) 때 `S.recommendations`(서버에서 다시 받는 값뿐)·친구 명단·집 명단을 비운다. 체험판의 슬롯 키 캐시는 건드리지 않는다. 개인 책·메모는 지우지 않는다.

## 5. 가계획과 달라진 점

| 가계획 | 이번 구현 | 이유 |
|---|---|---|
| `GET /friends?cursor=`, `GET /friends/requests?direction=&cursor=` 세 목록 + 커서 | `GET /friends` 한 번에 친구·받은·보낸 목록 | 두 사람 사이 행이 하나라 목록 크기는 사용자 수가 상한이고 베타는 수십 명이다. 화면도 세 목록과 별을 한 번에 그린다. 커서는 사용자가 수천 명이 되면 더한다(페이지 경계 문제도 없다) |
| 요청을 `/friends/requests/{id}`(요청 id)로 가리킴 | `/friends/requests/{publicId}`(상대 공개 번호) | 쌍마다 행 하나라 공개 번호가 곧 요청이다. 관계 행 id를 밖에 낼 필요가 없고 당사자 확인이 경로에서 끝난다 |
| 대화 작성자·참여자 상세에 `친구 요청` 버튼 | 친구 창 `친구 추가` 탭에 **최근 광장·모닥불에서 만난 사람** 목록과 `[친구 요청]` | 같은 공개 번호를 쓰고 긴 번호 입력이 없다. 광장 채팅창(창 밖 고정 영역)과 대화창 명단을 고치지 않아 겹침 위험이 적다. 나간 참여자는 번호가 없어 나오지 않는다 |
| 거절·취소·삭제 상태 구분 | 하나의 `ENDED` | 규칙(24시간)과 화면이 같다 |
| 마을 정원 승인 뒤 입장(#35) | 지금 마을 입장 규칙(`enterVillage`)을 그대로 지난다 | 정원 409는 아직 없다(AGENTS 다음 작업 ③). 생기면 같은 함수에 들어간다 |
| 계정 탈퇴 시 정리 | 외래 키 `ON DELETE CASCADE` | 탈퇴 기능이 아직 없다 |
| 실시간 친구 알림 | 만들지 않는다(가계획과 같음) | 조회 시점 갱신 |

빼지 않은 안전 요구: 서버 403 `FRIEND_REQUIRED`(방문·추천 모두), 정렬 쌍 유일 제약, 교차·수락/취소·삭제/추천 동시성, 재요청 24시간 대기(서버), 요청 횟수·대기 한도(서버), 삭제 뒤 받은 추천 유지, 내부 id 비노출, 노란 별만, 접속 상태 없음.

## 6. 결정 #107 (DECISIONS에 추가)

친구 요청·수락으로 친구가 되고, 마을 집 8채는 친구가 된 순서로 친구가 산다. 방문·추천은 서버가 친구만 허용한다(403 `FRIEND_REQUIRED`). **#81 ①②의 무작위 광장 발언자 배치를 대체**하고, **#62의 "공개 번호만 알면 추천" 권한을 친구로 좁힌다**(#62의 책 자격·한 권·닉네임 공개·집 주인 확인은 그대로). #66(접속 상태 없음) 유지.

## 7. 검사

- 서버 `FriendTest`: 요청→수락→양쪽 목록, 자기 요청, 없는 번호, 중복 요청(200, 행 하나), 교차 요청(409), 남의 요청 수락 불가, 수락/취소 경쟁(동시), 교차 요청 동시, 거절·취소·삭제 뒤 24시간 대기와 그 뒤 재요청, 보낸 대기 50 한도(동시), 분당 5회 제한, 목록 순서, 내부 id 없음.
- 서버 `NeighborTest` 갱신: 친구 아님 403(방문·추천), 삭제 뒤 403과 받은 추천 유지, 삭제/추천 경쟁. 기존 테스트는 친구 관계를 먼저 만든다.
- 회귀: `RecoveryCodeTest`에 복구 로그인 뒤 친구 목록 유지, `BackupTest`에 복원이 친구 관계를 바꾸지 않음.
- 화면 `scenarios.test.js`: 친구 창 탭·수락·거절·취소·삭제 확인, 번호 찾기·요청, 받은 요청 별, 마을 집 = 친구 순서(0·1·9명), 빈 집 → 친구 창, 명단 실패 문구, 9번째 친구 목록 방문, 내 방에서 목록 방문, 방문 중 403 → 마을로, 계정 전환 때 캐시 비움, 기존 추천 회귀.
- `npm run verify`, `cd backend && ./gradlew test`, `npm run e2e`(친구 창 겹침 점검 추가).

## 8. 검토 반영 (1차 검토: NEEDS CHANGES)

| 지적 | 반영 |
|---|---|
| **교착**: 요청자 `app_user`를 `FOR UPDATE`(`UserRepository.lock`)로 잠그면, `friendship`·`neighbor_recommendation`을 넣을 때 외래 키 확인이 부모 행에 거는 `FOR KEY SHARE`와 부딪친다. 교차 요청 동시(A→B·B→A), 요청과 추천 동시에서 서로 기다린다 | 요청 보내기는 `app_user` 행을 잠그지 않는다. 대신 광장·공유방 대화와 같은 **트랜잭션 권고 잠금** `pg_advisory_xact_lock(9_000_000_000 + 요청자 id)`로 같은 사람의 요청만 한 줄로 세운다(광장 7e9, 공유방 8e9와 겹치지 않는 범위). 친구 흐름 어디에서도 `app_user`를 `FOR UPDATE`로 잠그지 않으므로 외래 키 `KEY SHARE`와 부딪치지 않는다. 쌍 행 잠금(`FOR UPDATE`/`FOR SHARE`)은 그대로 둔다. 테스트에 "교차 요청 동시"와 "요청↔추천 동시"(교착 없이 둘 다 정상 응답)를 넣는다 |
| 권고: 한도 설정·테스트 방법 | 숫자는 설정으로 빼지 않고 `FriendService` 상수로 둔다(바꿀 일이 생기면 그때). 50개 한도·9명 테스트는 SQL로 행을 미리 넣는다. 분당 제한은 6번째 요청 429로 확인한다 |
| 권고: 방문 잠금 구분 | `FriendRepository.isFriend(a,b)`(잠금 없음, 방문)와 `lockFriend(a,b)`(`FOR SHARE`, 추천)를 나눈다. `NeighborService.house(userId, publicId, lock)` |
| 권고: 내 방에서 방문 | `visitFriend(pid)`는 내 방에서 먼저 `GET /neighbors/{pid}`로 확인한 뒤 성공하면 마을에 들어가 그 집으로 간다(실패면 내 방에 남아 문구). `enterVillage(after)`에 끝난 뒤 부를 함수를 받는다 |
| 권고: 명단 갱신 | 수락·삭제가 성공하면 `HOUSE.at = 0`(다음 입장 때 새로 받음). 지운 친구의 집은 그 자리에서 이름표를 "빈 집"으로 바꾸지 않고 누르면 "친구 목록에서 삭제한 이웃이에요"를 보인다 |
| 권고: 캐시 이관 | 서버 연결 모드에서는 로드 직후와 로그인 때 `S.recommendations`의 `me`와 공개 번호 키·`neighbor-N` 키를 지운다(서버에서 다시 받는 값뿐). 체험판은 그대로. DATA_API 앞머리 키 설명을 고친다 |
| 권고: 재요청 대기 범위 | 의도대로 둔다: 거절·취소·삭제 뒤 24시간은 **두 사람 누구도** 다시 요청할 수 없다(요청·취소 반복으로 상대에게 별을 켰다 껐다 하는 것도 막는다). 결정 #107에 적는다 |
| 권고: 결정 날짜·표시 | 날짜는 작업 지시대로 2026-11-29. #81·#62 행 머리에 "#107이 대체/좁힘" 표시를 더한다 |
| 권고: 집 테스트 | 0·1·8·9명을 확인한다 |

## 9. 구현 중 바뀐 점

| 계획 | 구현 | 이유 |
|---|---|---|
| 친구가 바뀌면(수락·삭제) `HOUSE.at = 0`으로 다음 입장 때 새로 받음 | **마을에 들어갈 때마다** 친구 목록을 새로 받는다(`enterVillage(after, fresh)`) | 실제 서버로 두 브라우저를 돌려 보니, 상대가 다른 기기에서 수락한 경우 내 화면은 로그인 때 받은 빈 명단을 써서 집이 비어 있었다. 재현 테스트를 먼저 추가하고 고쳤다. 들어갈 때 GET 한 번이 늘 뿐이다 |
| `friends.js`를 `neighbor-server.js` 뒤에 | `neighbor.js` 바로 뒤 | `render()`(창문 별)가 `FR`을 쓰는데 `render.js`보다 늦게 읽히면 처음 그릴 때 정의가 없다. 서버 호출은 실행 때만 해서 순서와 무관하다 |
| 숫자 한도 설정 | `FriendService` 상수 | 8절 그대로 |
