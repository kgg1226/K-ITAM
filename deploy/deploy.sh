#!/usr/bin/env bash
# 두 벌 번갈아 띄우는 배포(step-9 Q2·9-C). EC2 의 배포 폴더(이 파일이 있는 곳)에서 돈다.
# 앱은 두 벌(app-blue·app-green)이다. 이름의 blue·green 은 두 벌을 구분하는 표지일 뿐 색과 관계없다.
#
#   bash deploy.sh <이미지> [PR 번호]   예) bash deploy.sh 123456789012.dkr.ecr.ap-northeast-2.amazonaws.com/ledger:<커밋> 131
#   PR 번호는 CI 가 병합 커밋 제목에서 읽어 넘긴다(숫자만). 없으면 비운다. 커밋은 이미지 태그에서 읽는다
#
# 순서(05-operations "배포", step-9 "두 벌 번갈아 띄우기"):
#   1. 배포 전 DB 덤프 — 사람이 판단해 쓰는 롤백 지점. 자동 복귀는 이것을 쓰지 않는다
#   2. 마이그레이션 — 이미지 교체보다 먼저. 스키마는 앞으로만 간다. 소유 역할로 돌고, 이어 앱 · 백업 역할 권한을 맞춘다(13-268)
#   3. 꺼져 있는 벌을 새 이미지로 띄운다 → 컨테이너 헬스체크 통과를 기다린다(상한 HEALTH_WAIT)
#   4. nginx upstream 을 새 벌로 바꾸고 reload → nginx 를 거쳐 헬스체크(상한 HEALTH_WAIT)
#   5. 통과하면 이전 벌을 내린다. 실패하면 upstream 을 이전 벌로 되돌리고 새 벌을 내린다
#   6. 지난 이미지를 지운다 — 요청을 받는 벌의 것과 멈춰 둔 벌의 것, 둘만 남긴다(review R-16)
#   성공 · 실패 모두 끝에 배포 기록 한 줄을 남기고(변경 이력 "배포"), 성공은 메신저로 한 줄 알린다(05-operations "배포 기록과
#   성공 알림", 13-304 · 리뷰 R-258). 기록 · 알림이 실패해도 배포 결과는 바뀌지 않는다.
#   넘긴 뒤에 확인하는 이 순서는 2026-11-10 확정(step-9 "전환과 검사의 순서"). 새 벌이 잘못되면
#   최대 HEALTH_WAIT 동안 오류가 나간 뒤 자동으로 이전 벌로 돌아간다.
#
# 두 벌이 함께 뜬 동안 예약 작업이 양쪽에서 돈다. 작업 잠금(withJobLock)이 겹침을 막고,
# 이어서 두 번 도는 것은 작업의 멱등성이 막는다(step-9 실측 1).
set -euo pipefail

cd "$(dirname "$0")"
DIR=$PWD
IMAGE=${1:?배포할 이미지를 적는다}
# 배포 기록의 커밋 · PR(13-304). 꼴이 아니면 비운다 — 이 값은 명령 인자로만 넘기고 셸이 다시 읽지 않는다
COMMIT=${IMAGE##*:}
case "$COMMIT" in *[!0-9a-f]*|'') COMMIT='' ;; *) [ "${#COMMIT}" -ge 7 ] && [ "${#COMMIT}" -le 40 ] || COMMIT='' ;; esac
# 공개 버전 이미지(…/k-itam:v0.2.0 — 13-315 · 리뷰 R-267)는 태그가 커밋이 아니다. 공개 작업이 붙인 이미지 라벨에서 읽는다
if [ -z "$COMMIT" ]; then
  COMMIT=$(docker image inspect -f '{{ index .Config.Labels "org.opencontainers.image.revision" }}' "$IMAGE" 2>/dev/null || true)
  case "$COMMIT" in *[!0-9a-f]*|'') COMMIT='' ;; *) [ "${#COMMIT}" -ge 7 ] && [ "${#COMMIT}" -le 40 ] || COMMIT='' ;; esac
fi
PR=${2:-}
case "$PR" in *[!0-9]*|0*) PR='' ;; esac
HEALTH_WAIT=${HEALTH_WAIT:-60}      # 05-operations "헬스체크 60초"
OK_IN_A_ROW=${OK_IN_A_ROW:-3}       # nginx 를 거친 헬스체크가 연달아 이만큼 통과해야 넘어간다
DUMP_KEEP_DAYS=${DUMP_KEEP_DAYS:-30}

[ -f .env ] || { echo ".env 가 없다 — env.example 을 보고 만든다" >&2; exit 2; }
# 앱 · 백업 DB 역할 이름 · 비밀번호가 비었으면 채운다(13-268). 있는 값은 그대로 둔다
sh ./ops/db-roles.sh env .env
mkdir -p run/nginx run/dumps run/ops
STATE=run/images.env
touch "$STATE"

# COMPOSE_OVERRIDE — 검증용 덧붙임 Compose 파일(S3 호환 저장소 주소 등). 운영에서는 쓰지 않는다.
compose() { docker compose --env-file .env --env-file "$STATE" -f compose.yml ${COMPOSE_OVERRIDE:+-f "$COMPOSE_OVERRIDE"} "$@"; }
alert() { sh ./ops/alert.sh "$1" || true; }
envval() { sed -n "s/^$1=//p" "$2" | tail -1; }
record_deploy() { # 배포 기록 한 줄(13-304). <OK|FAIL> <요청을 받는 벌> [단계] [restored]. 그 벌 컨테이너의 서버 명령으로 — 앱과 같은 DB 역할
  local result=$1 svc=$2 stage=${3:-} restored=${4:-}
  [ -n "$COMMIT" ] || { echo "배포 기록을 남기지 않았다 — 이미지 태그가 커밋이 아니다" >&2; return 1; }
  [ -n "$svc" ] && [ -n "$(compose ps -q --status running "$svc" 2>/dev/null)" ] || return 1
  compose exec -T "$svc" npm run --silent deploy:record -- --result "$result" --commit "$COMMIT" \
    ${PR:+--pr "$PR"} ${stage:+--stage "$stage"} ${restored:+--restored}
}
fail() { # 배포 실패를 기록하고 경보를 낸 뒤 끝낸다. <단계> <경보 글> [restored]. 실패 기록은 그대로 요청을 받는 벌이 남긴다
  local note=''
  if [ "$ACTIVE" = none ] || ! record_deploy FAIL "app-$ACTIVE" "$1" "${3:-}"; then note=' 배포 기록을 남기지 못했다'; fi
  alert "$2${note:+ —$note}"
  exit 1
}
notice() { sh ./ops/alert.sh --notice "$1" || true; }
kst_now() { date -u -d "@$(( $(date +%s) + 32400 ))" '+%Y/%m/%d %H:%M'; }
db_roles() { # 앱 · 백업 역할과 권한을 맞춘다(ops/db-roles.sh). 값은 환경변수로 넘기고 SQL 은 표준 입력으로 — 명령줄에 비밀번호가 없다
  local k
  for k in POSTGRES_USER POSTGRES_DB DB_APP_USER DB_APP_PASSWORD DB_BACKUP_USER DB_BACKUP_PASSWORD; do export "$k=$(envval "$k" .env)"; done
  sh ./ops/db-roles.sh sql | compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U "$POSTGRES_USER" -d "$POSTGRES_DB" > /dev/null
}
setstate() { # 키=값 을 상태 파일에 쓴다. 다른 줄은 그대로 둔다
  local tmp; tmp=$(mktemp "$STATE.XXXX")
  grep -v "^$1=" "$STATE" > "$tmp" || true
  echo "$1=$2" >> "$tmp"
  mv "$tmp" "$STATE"
}
health_of() { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$(compose ps -q "$1")" 2>/dev/null || echo missing; }
point_nginx_to() { # nginx 가 요청을 받는 벌을 바꾼다. 파일은 통째로 바꿔 끼운다(반쯤 쓴 파일을 읽지 않게)
  printf 'set $ledger_app %s:3000;\n' "$1" > run/nginx/active-app.conf.tmp
  mv run/nginx/active-app.conf.tmp run/nginx/active-app.conf
  if [ -n "$(compose ps -q --status running nginx)" ]; then
    compose exec -T nginx nginx -t -q && compose exec -T nginx nginx -s reload
  else
    compose up -d --no-deps nginx
  fi
}
via_nginx_ok() { # nginx·인증서·app·DB 를 한 번에 본다. 이름은 이 서버 자신으로 풀고, 프록시 변수가 있어도 거치지 않는다
  # 인증서는 acme 가 받은 공인 인증서라 서버 OS 의 기본 신뢰 저장소로 검증한다 — 사내 CA 루트 인증서는 2026-12-16 13-243 뒤 서버에 없다(13-335 · R-283)
  local host; host=$(envval LEDGER_HOST .env)
  local ok=0 waited=0
  while [ "$waited" -lt "$HEALTH_WAIT" ]; do
    if curl -fsS --max-time 3 --noproxy '*' --resolve "$host:443:127.0.0.1" \
         "https://$host/api/health" 2>/dev/null | grep -qx ok; then
      ok=$((ok + 1)); [ "$ok" -ge "$OK_IN_A_ROW" ] && return 0
    else
      ok=0
    fi
    sleep 2; waited=$((waited + 2))
  done
  return 1
}
prune_old_images() { # 지난 app 이미지를 지운다(review R-16). 배포마다 app 층이 936MB 씩 쌓인다.
  # 남기는 것은 상태 파일에 적힌 두 벌의 이미지다. 둘 가운데 하나라도 읽지 못하면 아무것도 지우지 않는다 —
  # 판정할 수 없는 것을 "지워도 된다" 로 처리하지 않는다(07-pitfalls 56). 처음 배포한 뒤에는 한 벌뿐이라 여기로 온다.
  local blue green
  blue=$(envval BLUE_IMAGE "$STATE"); green=$(envval GREEN_IMAGE "$STATE")
  if [ -z "$blue" ] || [ -z "$green" ]; then
    alert "지난 이미지를 지우지 않았다 — 상태 파일에 두 벌의 이미지가 다 적혀 있지 않다(처음 배포한 뒤라면 정상이다). 배포는 끝났다"
    return 0
  fi
  # 두 벌의 이미지와 같은 저장소 이름을 가진 것만 본다. backup·nginx·postgres 이미지는 이름이 달라 닿지 않는다.
  local repo img removed=0 failed=0
  for repo in $(printf '%s\n%s\n' "${blue%:*}" "${green%:*}" | sort -u); do
    for img in $(docker image ls --format '{{.Repository}}:{{.Tag}}' "$repo"); do
      case "$img" in "$blue"|"$green"|*":<none>") continue ;; esac
      # 강제로 지우지 않는다. 컨테이너가 쓰고 있는 이미지는 실패로 남는다.
      if docker image rm "$img" > /dev/null 2>&1; then removed=$((removed + 1)); else failed=$((failed + 1)); fi
    done
  done
  echo "지난 이미지 정리 — ${removed}개 지움, 남긴 것: $blue · $green"
  [ "$failed" -eq 0 ] || alert "지난 이미지 ${failed}개를 지우지 못했다 — 배포는 끝났다. 서버에서 docker image ls 로 본다"
}

# 배포는 한 번에 하나 — 두 배포가 겹치면 두 벌이 모두 바뀐다.
exec 9> run/deploy.lock
flock -n 9 || { echo "다른 배포가 돌고 있다" >&2; exit 3; }

ACTIVE=$(envval ACTIVE "$STATE"); ACTIVE=${ACTIVE:-none}
case "$ACTIVE" in blue) NEXT=green ;; *) NEXT=blue ;; esac
OLD_IMAGE_OF_NEXT=$(envval "$(echo "$NEXT" | tr a-z A-Z)_IMAGE" "$STATE")
echo "지금 요청을 받는 벌: $ACTIVE → 새 벌: $NEXT ($IMAGE)"

# 0 · DB 가 떠 있어야 덤프와 마이그레이션을 한다. backup 도 같은 판으로 맞춘다(바뀐 것이 없으면 그대로).
compose up -d --wait postgres
# 역할을 먼저 맞춘다 — backup 이 백업 역할로 접속한다. 빈 DB(첫 설치)면 표 권한은 마이그레이션 뒤(2)에 붙는다
db_roles || fail ROLES "배포 실패 — DB 역할을 맞추지 못했다(ops/db-roles.sh). 요청을 받는 벌($ACTIVE)은 그대로다"
compose up -d --build --no-deps backup || alert "backup 컨테이너를 올리지 못했다 — 배포는 계속한다. 백업이 돌지 않을 수 있다"
# 인증서 갱신(리뷰 R-178). nginx 는 --no-deps 로 띄우므로 여기서 먼저 올린다. 이미 인증서가 있으면 바로 healthy 다.
# 첫 설치에서 인증서를 받지 못하면 nginx 가 뜨지 못해 4 의 헬스체크가 실패하고 경보가 간다 — 이유는 acme 로그(deploy/README "DNS 설정")
compose up -d --no-deps --wait --wait-timeout 600 acme || alert "acme 컨테이너가 인증서를 놓지 못했다 — 값(.env)과 로그를 본다(deploy/README \"DNS 설정\")"

# 1 · 배포 전 덤프 — 롤백 지점. 이미지 이름은 파일명에 넣지 않고 옆 파일에 적는다.
stamp=$(date -u +%Y%m%dT%H%M%SZ)
dump="run/dumps/predeploy-$stamp.dump"
PGU=$(envval POSTGRES_USER .env); PGD=$(envval POSTGRES_DB .env)
compose exec -T postgres pg_dump -Fc -U "$PGU" -d "$PGD" > "$dump"
echo "$IMAGE" > "$dump.image"
echo "배포 전 덤프: $dump ($(wc -c < "$dump") bytes)"
if [ -n "$(compose ps -q --status running backup 2>/dev/null)" ]; then
  # 다른 리전으로도 보낸다(9-D). backup 컨테이너가 없으면 서버에만 남는다.
  compose exec -T backup sh /backup/upload.sh predeploy < "$dump" || alert "배포 전 덤프를 백업 위치로 보내지 못했다 — 서버에는 남아 있다($dump)"
fi
find run/dumps -name 'predeploy-*' -mtime +"$DUMP_KEEP_DAYS" -delete
# 복구 직전 덤프(restore.sh live)도 같은 기간이 지나면 지운다(13-276 · 리뷰 R-226)
find run/dumps -name 'before-restore-*' -mtime +"$DUMP_KEEP_DAYS" -delete

# 2 · 마이그레이션 — 새 이미지로, 이미지 교체보다 먼저. 소유 역할로 돈다(앱 역할은 표를 만들 수 없다, 13-268).
# 접속 문자열은 환경변수로만 넘긴다(-e DATABASE_URL 에 값을 적지 않는다) — 명령줄 · ps 에 비밀번호가 보이지 않게.
setstate "$(echo "$NEXT" | tr a-z A-Z)_IMAGE" "$IMAGE"
if ! DATABASE_URL="postgresql://$PGU:$(envval POSTGRES_PASSWORD .env)@postgres:5432/$PGD" \
     compose run --rm --no-deps -e DATABASE_URL "app-$NEXT" npm run --silent db:deploy; then
  setstate "$(echo "$NEXT" | tr a-z A-Z)_IMAGE" "$OLD_IMAGE_OF_NEXT"
  fail MIGRATE "배포 실패 — 마이그레이션이 실패했다. 요청을 받는 벌($ACTIVE)은 그대로다. 덤프: $dump"
fi
# 새 표 · 함수에 앱 역할 권한을 붙인다. 새 벌을 띄우기 전에 — 권한이 없으면 새 벌이 새 표를 읽지 못한다
if ! db_roles; then
  setstate "$(echo "$NEXT" | tr a-z A-Z)_IMAGE" "$OLD_IMAGE_OF_NEXT"
  fail ROLES "배포 실패 — 마이그레이션 뒤 DB 권한을 맞추지 못했다(ops/db-roles.sh). 요청을 받는 벌($ACTIVE)은 그대로다. 덤프: $dump"
fi

# 3 · 새 벌을 띄우고 컨테이너 헬스체크를 기다린다.
compose up -d --no-deps --force-recreate "app-$NEXT"
waited=0
until [ "$(health_of "app-$NEXT")" = healthy ]; do
  if [ "$waited" -ge "$HEALTH_WAIT" ]; then
    compose stop "app-$NEXT" || true
    setstate "$(echo "$NEXT" | tr a-z A-Z)_IMAGE" "$OLD_IMAGE_OF_NEXT"
    fail HEALTH "배포 실패 — 새 벌($NEXT)이 ${HEALTH_WAIT}초 안에 헬스체크를 통과하지 못했다. 요청을 받는 벌($ACTIVE)은 그대로다"
  fi
  sleep 2; waited=$((waited + 2))
done
echo "새 벌 healthy (${waited}초)"

# 4 · nginx 를 새 벌로 돌리고, nginx 를 거쳐 다시 본다.
point_nginx_to "app-$NEXT"
if ! via_nginx_ok; then
  if [ "$ACTIVE" != none ]; then point_nginx_to "app-$ACTIVE"; fi
  compose stop "app-$NEXT" || true
  setstate "$(echo "$NEXT" | tr a-z A-Z)_IMAGE" "$OLD_IMAGE_OF_NEXT"
  # 요청을 새 벌로 넘겼다가 되돌렸다 — "이전 판으로 복귀"(13-304 ②). 첫 설치(이전 벌 없음)는 되돌릴 곳이 없어 복귀가 아니다
  fail NGINX "배포 실패 — nginx 를 거친 헬스체크가 ${HEALTH_WAIT}초 안에 통과하지 못해 이전 벌($ACTIVE)로 되돌렸다" "$([ "$ACTIVE" != none ] && echo yes)"
fi

# 5 · 이전 벌을 내린다. 지우지 않고 멈춰 둔다 — 다음 배포가 그 자리를 새 이미지로 다시 만든다.
if [ "$ACTIVE" != none ]; then compose stop "app-$ACTIVE"; fi
setstate ACTIVE "$NEXT"
echo "배포 끝 — 요청을 받는 벌: $NEXT"
# 배포 기록 · 성공 알림(13-304). 실패해도 배포는 끝났다 — 경보만 낸다
record_deploy OK "app-$NEXT" || alert "배포는 끝났지만 배포 기록을 남기지 못했다 — 변경 이력에 이 배포가 없다"
notice "배포 완료 · ${PR:+PR #$PR · }${COMMIT:0:7}${COMMIT:+ · }$(kst_now)"

# 6 · 지난 이미지를 지운다. 배포는 이미 끝났다 — 여기서 무엇이 잘못돼도 배포를 실패로 만들지 않는다.
prune_old_images || alert "지난 이미지 정리가 중간에 멈췄다 — 배포는 끝났다"
