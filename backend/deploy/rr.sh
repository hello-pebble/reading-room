#!/usr/bin/env bash
# 독서 공유방 무중단 배포(블루/그린). VM에서 실행한다. 절차 설명은 docs/DEPLOY.md
#   rr.sh deploy | rollback <버전> | versions
set -u

REPO="${RR_REPO:-$HOME/reading-room}"
SITE="${RR_SITE:-/home/ubuntu/caddy/sites/readingroom.caddy}" # Caddy 컨테이너의 /etc/caddy = /home/ubuntu/caddy
CADDY="${RR_CADDY:-caddy}"
CADDYFILE=/etc/caddy/Caddyfile
URL="${RR_URL:-https://readingroom.duckdns.org}"
LOG="${RR_LOG:-$HOME/deploys.log}"
LOCK="${RR_LOCK:-/tmp/rr.lock}"
TRIES="${RR_TRIES:-40}"
PAUSE="${RR_SLEEP:-3}"
NAMES='reading-room reading-room-blue reading-room-green'
TARGET='reverse_proxy[[:space:]]+reading-room(-blue|-green)?:8080'

die() { echo "$*" >&2; exit 1; }
docker_() { sudo docker "$@"; }

# 지금 요청을 받는 컨테이너 이름. Caddy 사이트 파일이 기준이다
active() { grep -oE "$TARGET" "$SITE" 2>/dev/null | awk '{print $2}' | cut -d: -f1; }

lock() {
  exec 9>"$LOCK"
  flock -n 9 || die "다른 배포가 돌고 있어요"
}

# 아무것도 만들기 전에 확인한다
precheck() {
  [ -w "$SITE" ] || die "Caddy 사이트 파일을 쓸 수 없어요: $SITE"
  [ "$(grep -cE "$TARGET" "$SITE")" = 1 ] || die "사이트 파일에 reverse_proxy reading-room…:8080 줄이 하나 있어야 해요: $SITE"
  local pool
  pool=$(grep '^DB_POOL_SIZE=' "$REPO/.env" 2>/dev/null | tail -1 | cut -d= -f2 | tr -d ' \r')
  [[ "$pool" =~ ^[1-7]$ ]] || die ".env의 DB_POOL_SIZE는 1~7이어야 해요(둘이 함께 떠도 DB 연결 한도 안이어야 해요)"
}

running() { [ "$(docker_ inspect "$1" -f '{{.State.Running}}' 2>/dev/null)" = true ]; }
answer() { docker_ exec "$CADDY" wget -qO- "http://$1:8080/health" 2>/dev/null; }

healthy() { # $1 = 확인할 응답, $2 = 버전
  [[ "$1" == *"\"version\":\"$2\""* ]]
}

reload() { docker_ exec "$CADDY" caddy reload --config "$CADDYFILE"; }

# 지난 배포가 중간에 끊겼으면 Caddy가 읽어 둔 대상이 파일과 다를 수 있다.
# 아무것도 지우기 전에 파일의 컨테이너가 살아 있는지 보고 Caddy를 파일에 맞춘다
sync_caddy() { # $1 = 파일의 대상. 0 = 그것이 받는 중, 1 = 아무도 떠 있지 않음(점검 배포)
  local n
  if running "$1" && [ -n "$(answer "$1")" ]; then
    reload || die "Caddy reload 실패: 아무것도 바꾸지 않았어요"
    return 0
  fi
  for n in $NAMES; do
    [ "$n" != "$1" ] && running "$n" &&
      die "사이트 파일의 $1 은(는) 응답이 없는데 $n 이(가) 떠 있어요. 어느 쪽이 받는지 확인하고 $SITE 를 고쳐 주세요"
  done
  return 1
}

write_site() { # $1 = 내용. 파일을 덮어써서 권한을 그대로 둔다
  printf '%s\n' "$1" >"$SITE" && [ "$(cat "$SITE")" = "$1" ]
}

# 옛 대상으로 되돌리고 reload한다. 실패하면 컨테이너를 지우면 안 된다
restore() { # $1 = 원래 내용
  write_site "$1" || { echo "사이트 파일을 되돌리지 못했어요: $SITE (원래 내용: $1)" >&2; return 1; }
  reload
}

switch_to() { # $1 = 버전: 반대 색을 띄워 확인한 뒤 전환하고 옛 컨테이너를 내린다
  local v=$1 old new net before after n i ok= up=1
  old=$(active)
  new=reading-room-blue
  [ "$old" = reading-room-blue ] && new=reading-room-green
  net=$(docker_ inspect "$old" -f '{{range $k, $v := .NetworkSettings.Networks}}{{$k}}{{end}}')
  [ -n "$net" ] || die "$old 컨테이너를 못 찾았어요"
  sync_caddy "$old" || { up=; echo "지금 받는 컨테이너가 없어요(서비스가 내려가 있어요). 새로 올립니다" >&2; }

  docker_ rm -f "$new" >/dev/null 2>&1 # 지난번에 남은 것
  docker_ run -d --name "$new" --restart unless-stopped --network "$net" --env-file "$REPO/.env" "reading-room:$v" >/dev/null ||
    { docker_ rm -f "$new" >/dev/null 2>&1; die "새 컨테이너를 못 띄웠어요${up:+: 옛 버전이 그대로 받고 있어요}"; }

  echo "새 컨테이너($new) 시작 기다리는 중..."
  for ((i = 0; i < TRIES; i++)); do
    healthy "$(answer "$new")" "$v" && { ok=1; break; }
    sleep "$PAUSE"
  done
  if [ -z "$ok" ]; then
    echo "마지막 로그:" >&2
    docker_ logs --tail 30 "$new" >&2
    docker_ rm -f "$new" >/dev/null
    die "새 버전이 안 떠요${up:+: 옛 버전이 그대로 받고 있어요}"
  fi

  before=$(cat "$SITE")
  after=$(printf '%s\n' "$before" | sed -E "s/$TARGET/reverse_proxy $new:8080/")
  # 여기서부터 확인이 끝나기 전에 끊기면(Ctrl-C, SSH 끊김) 옛 대상으로 되돌리고 두 컨테이너를 남긴다
  trap 'trap "" INT TERM HUP; [ -n "$up" ] && restore "$before" >/dev/null 2>&1; echo "중간에 끊겼어요. rr-versions로 확인하고 다시 배포하세요" >&2; exit 1' INT TERM HUP
  if ! write_site "$after" || ! docker_ exec "$CADDY" caddy validate --config "$CADDYFILE" >/dev/null || ! reload; then
    restore "$before" || die "Caddy 전환과 되돌리기가 모두 실패했어요. $SITE 를 확인하고 손으로 reload 하세요(두 컨테이너를 남겨 뒀어요)"
    docker_ rm -f "$new" >/dev/null
    die "Caddy 전환 실패${up:+: 옛 버전이 그대로 받고 있어요}"
  fi

  ok=
  for ((i = 0; i < 5; i++)); do
    healthy "$(curl -fs "$URL/health")" "$v" && { ok=1; break; }
    sleep "$PAUSE"
  done
  if [ -z "$ok" ]; then
    # 옛 것이 멈춰 있으면 되돌릴 곳이 없으니 새 것을 그대로 둔다
    [ -n "$up" ] || die "바깥 주소에서 새 버전이 안 보여요. $new 은(는) 떠 있고 Caddy도 그쪽을 봐요. 주소와 Caddy를 확인하세요"
    restore "$before" || die "Caddy를 되돌리지 못했어요. $SITE 를 확인하고 손으로 reload 하세요(두 컨테이너를 남겨 뒀어요)"
    docker_ rm -f "$new" >/dev/null
    die "바깥 주소에서 새 버전이 안 보여요: 옛 버전으로 되돌렸어요"
  fi
  trap - INT TERM HUP

  for n in $NAMES; do # 옛 것과, 끊긴 배포가 남긴 것
    [ "$n" != "$new" ] && docker_ inspect "$n" >/dev/null 2>&1 || continue
    docker_ stop -t 15 "$n" >/dev/null # 진행 중인 요청은 끝내고, 남은 실시간 연결은 끊는다
    docker_ rm "$n" >/dev/null
  done
  echo "$(TZ=Asia/Seoul date '+%F %T') $v" >>"$LOG"
  echo "반영 완료: $v ($new)"
}

build_and_switch() {
  cd "$REPO" || die "저장소가 없어요: $REPO"
  local v
  v=$(git describe --tags --always)
  docker_ build --build-arg APP_VERSION="$v" -t "reading-room:$v" . || die "빌드 실패: 서버는 그대로예요"
  switch_to "$v"
  docker_ images reading-room --format '{{.Tag}}' | grep -v '^latest$' | tail -n +6 |
    while read -r tag; do docker_ rmi "reading-room:$tag" >/dev/null; done
  docker_ image prune -f >/dev/null
}

versions() {
  echo "== 남아 있는 이미지 (되돌릴 수 있는 버전) =="
  docker_ images reading-room --format '{{.Tag}}\t{{.CreatedSince}}'
  echo "== 지금 받는 컨테이너 =="
  docker_ inspect "$(active)" -f '{{.Name}} {{.Config.Image}}'
  echo "== 최근 배포 기록 =="
  tail -5 "$LOG" 2>/dev/null
}

case "${1:-}" in
  deploy)
    lock
    precheck
    cd "$REPO" || die "저장소가 없어요: $REPO"
    git pull --ff-only && git fetch --tags -q || die "받기 실패: 서버는 그대로예요"
    exec bash "$REPO/backend/deploy/rr.sh" _continue # 새로 받은 스크립트로 잇는다(잠금은 물려받는다)
    ;;
  _continue)
    precheck
    build_and_switch
    ;;
  rollback)
    [ -n "${2:-}" ] || { versions; die "사용법: rr-rollback <버전>"; }
    lock
    precheck
    docker_ image inspect "reading-room:$2" >/dev/null 2>&1 || die "그 버전의 이미지가 없어요: $2 (rr-versions로 확인)"
    switch_to "$2"
    ;;
  versions) versions ;;
  *) die "사용법: rr.sh deploy | rollback <버전> | versions" ;;
esac
