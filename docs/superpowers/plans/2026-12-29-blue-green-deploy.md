# 무중단 배포(블루/그린) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax.

**Goal:** `rr-deploy`·`rr-rollback`이 요청 실패 없이 컨테이너를 바꾼다.

**Architecture:** `backend/deploy/rr.sh` 하나가 반대 색 컨테이너를 띄워 확인한 뒤 Caddy 사이트 파일의 대상을 바꾸고 옛 컨테이너를 내린다. 테스트는 가짜 `sudo`·`docker`·`curl`·`git`으로 한다.

**Tech Stack:** bash, Docker, Caddy, node:test

**Spec:** `docs/superpowers/specs/2026-12-29-blue-green-deploy-design.md`

## Global Constraints

- 컨테이너: `reading-room-blue`, `reading-room-green`, 처음 한 번의 옛 것 `reading-room`. 포트 8080, 호스트 포트를 열지 않는다.
- 사이트 파일 `/home/ubuntu/caddy/sites/readingroom.caddy`, Caddy 컨테이너 `caddy`, 설정 `/etc/caddy/Caddyfile`, 바깥 주소 `https://readingroom.duckdns.org`.
- `.env`의 `DB_POOL_SIZE`는 1~7. 헬스 확인 최대 2분, `version` 일치. 옛 컨테이너는 `stop -t 15`. 이미지는 최근 5개.
- 새 npm 의존성 없음. 안내 문구와 커밋 메시지는 한국어. `.env` 값은 출력·로그에 남기지 않는다.

## Review Focus

- 사이트 파일에 `reverse_proxy reading-room…:8080`이 없거나 쓸 수 없음 → 아무것도 만들기 전에 멈춘다.
- 이전 배포가 남긴 반대 색 컨테이너 → 지우고 다시 띄운다(받는 중인 컨테이너는 절대 지우지 않는다).
- 배포를 두 번 동시에 실행 → 두 번째는 바로 거절.
- `git pull` 실패·빌드 실패 → 서버와 사이트 파일 그대로.
- 되돌릴 버전 이미지가 없음 → 컨테이너를 만들기 전에 멈춘다.

---

### Task 1: `rr.sh`와 테스트

**Files:**
- Create: `backend/deploy/rr.sh`, `tests/deploy.test.js`
- Modify: `package.json` (`test`에 `tests/deploy.test.js` 추가)

**Interfaces:**
- Produces: `bash backend/deploy/rr.sh deploy | rollback <버전> | versions`. 실패는 종료 코드 1과 한국어 한 줄.
- 덮어쓸 수 있는 환경변수(기본값은 Global Constraints): `RR_REPO`(`$HOME/reading-room`), `RR_SITE`, `RR_CADDY`, `RR_URL`, `RR_LOG`(`$HOME/deploys.log`), `RR_LOCK`(`/tmp/rr.lock`), `RR_TRIES`(40, 3초 간격), `RR_SLEEP`(3).

- [ ] **Step 1: 실패하는 테스트 작성.** 임시 폴더에 가짜 `sudo`(인자를 그대로 실행)·`docker`·`curl`·`git`·`sleep`을 만들어 `PATH` 앞에 두고, 호출을 파일에 적게 한다. 환경변수로 갈래를 고른다. 테스트와 단언:

| 테스트 | 단언 |
|---|---|
| 처음 전환 | `reading-room`이 받는 중 → `blue` 실행, 사이트 파일이 `reading-room-blue:8080`, `reading-room`을 `stop -t 15` 뒤 `rm`, 종료 0, 로그에 버전 |
| 색 번갈기 | `blue`가 받는 중 → `green`, 반대도 |
| 새 컨테이너 헬스 실패 / 버전 다름 | 종료 1, 사이트 파일 그대로, 새 색만 삭제, 옛 것 `stop` 없음 |
| `caddy validate` 실패 / `reload` 실패 | 종료 1, 사이트 파일 원래대로, 새 색 삭제 |
| 바깥 확인 실패 | 종료 1, 사이트 파일 원래대로, `reload` 2번, 옛 것 유지 |
| `DB_POOL_SIZE` 없음·0·8 | 종료 1, `docker run`·`build` 없음 |
| 사이트 파일에 대상 없음 | 종료 1, `run`·`build` 없음 |
| 잠금 잡힌 상태 | 종료 1, `docker` 호출 없음 |
| `git pull` 실패 / 빌드 실패 | 종료 1, `run` 없음, 사이트 파일 그대로 |
| rollback | `build` 없음, 그 버전으로 `run`; 이미지 없으면 `run` 없이 종료 1 |
| 출력 | 어떤 갈래에서도 `.env`의 비밀 값이 표준 출력·로그에 없음 |

- [ ] **Step 2:** `npm test` → 새 테스트만 실패(`rr.sh` 없음).
- [ ] **Step 3: `rr.sh` 구현.** 설계서 "동작" 1~8 순서. 정한 것:
  - 받는 색은 사이트 파일의 `reverse_proxy <이름>:8080`에서 읽는다. 네트워크는 그 컨테이너에서 읽는다.
  - 새 컨테이너: `docker run -d --name <색> --restart unless-stopped --network <net> --env-file $RR_REPO/.env reading-room:<v>`
  - 안쪽 확인: `docker exec $RR_CADDY wget -qO- http://<색>:8080/health`, 바깥 확인: `curl -fs $RR_URL/health`
  - 파일은 `cat 임시 > 사이트파일`로 덮어써 권한을 유지한다.
  - 잠금은 `flock -n`. `deploy`는 `git pull --ff-only`와 `fetch --tags` 뒤 `exec bash "$RR_REPO/backend/deploy/rr.sh" _continue`로 새 스크립트를 잇는다(잠금은 물려받으므로 다시 잡지 않는다).
- [ ] **Step 4:** `npm run verify` → 전부 통과. `bash -n backend/deploy/rr.sh`.
- [ ] **Step 5:** 커밋 `무중단 배포 스크립트(블루/그린)`.

### Task 2: 문서

**Files:** Modify `docs/DEPLOY.md`, `docs/DECISIONS.md`, `docs/DEVELOPMENT.md`, `AGENTS.md`(배포 줄), `backend/README.md`, 설계서(상태: 승인).

- [ ] **Step 1:** `DEPLOY.md` 5)를 새 절차로 바꾼다. `~/.bashrc`에 둘 것은 아래 세 줄이고 옛 함수는 지운다. 처음 한 번은 `main` 머지 뒤 `git pull` → 세 줄 추가 → `source ~/.bashrc` → `rr-deploy`. 점검 배포(삭제·이름 바꾸기 마이그레이션) 절차, 배포 중 1초마다 `/health`를 부르는 확인 명령, 3)·4)의 컨테이너 이름 안내도 맞춘다.

```bash
rr-deploy()   { bash ~/reading-room/backend/deploy/rr.sh deploy; }
rr-rollback() { bash ~/reading-room/backend/deploy/rr.sh rollback "$@"; }
rr-versions() { bash ~/reading-room/backend/deploy/rr.sh versions; }
```

- [ ] **Step 2:** `DECISIONS.md`에 다음 번호로 결정 추가(2026-12-29, 블루/그린 전환 방식, 추가만 하는 마이그레이션 조건).
- [ ] **Step 3:** `npm run verify` 통과 확인, 커밋 `문서: 무중단 배포 절차`, 푸시.
