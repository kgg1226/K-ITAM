#!/usr/bin/env bash
# 운영 비밀값 교체 한 명령(05-operations "환경과 비밀" · 01-structure R-209). 배포 폴더(/srv/ledger)에서 돈다.
#
#   bash ops/rotate-secret.sh db        [수행자]    DB 소유 역할 비밀번호(POSTGRES_PASSWORD)를 바꾼다 — 마이그레이션 · 복구만 쓴다
#   bash ops/rotate-secret.sh app-db    [수행자]    DB 앱 역할 비밀번호(DB_APP_PASSWORD)를 바꾼다 — 요청을 받는 벌을 다시 띄운다
#   bash ops/rotate-secret.sh backup-db [수행자]    DB 백업 역할 비밀번호(DB_BACKUP_PASSWORD)를 바꾼다 — backup 을 다시 띄운다
#   bash ops/rotate-secret.sh auth [수행자]    로그인 서명 비밀(BETTER_AUTH_SECRET)을 바꾼다 — 모든 사용자가 다시 로그인한다
#   bash ops/rotate-secret.sh data-key [수행자] 저장 비밀 암호화 키(DATA_ENCRYPTION_KEY)를 바꾸고 저장한 접근 키를 새 키로 다시 잠근다(R-288)
#
# 연 1회 또는 담당자가 바뀔 때 한다(정기 점검 "비밀 값 교체"). 1년에 한 번 하는 일이라 매번 처음 하는 일이 된다 —
# 그래서 순서를 사람이 기억하지 않게 한 명령으로 둔다(restore.sh 와 같은 이유).
#
# - **새 값은 화면 · 로그 · 기록 어디에도 찍지 않는다.** .env(권한 600)에만 들어간다. 실행 기록은 날짜 · 수행자 ·
#   바꾼 이름 · 결과만 run/rotations/rotations.log 에 남는다(ISMS-P 2.7.2 증적).
# - DB 비밀번호(역할 셋 — 13-268)는 .env 만 바꾸면 접속이 끊긴다 — postgres 이미지는 데이터 폴더를 처음 만들 때만 그 값을 읽는다.
#   그래서 DB 역할 비밀번호를 먼저 바꾸고 .env 를 고친다. 스키마를 건드리지 않으므로 마이그레이션과는 다른 일이다.
# - 중간에 실패하면 원래 값으로 되돌리고(DB 역할 · .env 둘 다) 경보를 보낸 뒤 멈춘다.
# - 배포와 겹치지 않게 deploy.sh 와 같은 잠금(run/deploy.lock)을 쓴다.
# - 교체 뒤 할 일(사람): .env 오프라인 사본을 같은 날 새로 만든다(05-operations "백업").
set -euo pipefail

cd "$(dirname "$0")/.."
WHAT=${1:?db · app-db · backup-db · auth · data-key 가운데 하나}
BY=${2:-${SUDO_USER:-$(id -un)}}
HEALTH_WAIT=${HEALTH_WAIT:-60}
STATE=run/images.env

[ -f .env ] || { echo ".env 가 없다" >&2; exit 2; }
# 역할 셋(13-268 · ops/db-roles.sh) — 비밀번호를 바꿀 DB 역할의 이름이 든 칸
case "$WHAT" in
  db)        KEY=POSTGRES_PASSWORD;  ROLE_KEY=POSTGRES_USER ;;
  app-db)    KEY=DB_APP_PASSWORD;    ROLE_KEY=DB_APP_USER ;;
  backup-db) KEY=DB_BACKUP_PASSWORD; ROLE_KEY=DB_BACKUP_USER ;;
  auth)      KEY=BETTER_AUTH_SECRET; ROLE_KEY= ;;
  data-key)  KEY=DATA_ENCRYPTION_KEY; ROLE_KEY= ;;
  *) echo "db · app-db · backup-db · auth · data-key 가운데 하나를 적는다" >&2; exit 2 ;;
esac
mkdir -p run/rotations
touch "$STATE"

# COMPOSE_OVERRIDE — 검증용 덧붙임 Compose 파일. 운영에서는 쓰지 않는다.
compose() { docker compose --env-file .env --env-file "$STATE" -f compose.yml ${COMPOSE_OVERRIDE:+-f "$COMPOSE_OVERRIDE"} "$@"; }
alert() { sh ./ops/alert.sh "$1" || true; }
envval() { sed -n "s/^$1=//p" "$2" | tail -1; }
health_of() { docker inspect -f '{{if .State.Health}}{{.State.Health.Status}}{{else}}none{{end}}' "$(compose ps -q "$1")" 2>/dev/null || echo missing; }
record() { printf '%s · %s · %s · %s\n' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$BY" "$KEY" "$1" >> run/rotations/rotations.log; }

# .env 의 한 줄을 바꾼다. 값은 인자가 아니라 표준 입력으로 받는다 — 프로세스 목록(ps)에 보이지 않게.
# 파일은 같은 권한(600)의 새 파일로 통째로 바꿔 끼운다(반쯤 쓴 .env 를 남기지 않게).
set_env() {
  local key=$1 val tmp
  IFS= read -r val
  tmp=$(mktemp .env.XXXXXX); chmod 600 "$tmp"
  awk -v k="$key" 'BEGIN { getline v < "/dev/stdin" } index($0, k "=") == 1 { print k "=" v; done = 1; next } { print } END { if (!done) print k "=" v }' .env > "$tmp" <<< "$val"
  mv "$tmp" .env
}

# DB 역할 비밀번호를 바꾼다. SQL 은 표준 입력으로 넘긴다(명령줄 · ps 에 안 보임).
# 실패한 문장이 서버 로그에 그대로 남지 않게 이 세션만 문장 기록을 끈다(postgres 는 오류 난 문장을 기본으로 로그에 적는다).
# 바꾸는 일은 소유 역할이 한다(postgres 컨테이너 안 로컬 접속).
alter_db_password() { # $1=바꿀 역할, 표준 입력=새 비밀번호
  local user=$1 pw
  IFS= read -r pw
  case "$pw" in *[!A-Za-z0-9]*|'') echo "DB 비밀번호는 영숫자만 쓴다(env.example)" >&2; return 1 ;; esac
  printf "SET log_min_error_statement = 'panic';\nSET log_statement = 'none';\nALTER ROLE \"%s\" PASSWORD '%s';\n" "$user" "$pw" \
    | compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U "$(envval POSTGRES_USER .env)" -d "$(envval POSTGRES_DB .env)" > /dev/null
}

wait_healthy() { # $1=서비스
  local waited=0
  until [ "$(health_of "$1")" = healthy ]; do
    [ "$waited" -ge "$HEALTH_WAIT" ] && return 1
    sleep 2; waited=$((waited + 2))
  done
}

# 비밀이 바뀐 컨테이너를 다시 만든다. 요청을 받는 벌(app)이 healthy 가 되어야 통과다 —
# /api/health 는 DB 에 질의하므로 새 DB 비밀번호 · 새 연결까지 확인된다.
restart_and_check() {
  case "$WHAT" in
    auth|app-db)
      compose up -d --no-deps --force-recreate "app-$ACTIVE" > /dev/null 2>&1 || return 1
      wait_healthy "app-$ACTIVE" ;;
    data-key)
      # 앞 키(DATA_ENCRYPTION_KEY_PREVIOUS)와 새 키를 함께 넘긴 벌에서 저장한 비밀을 다시 잠근다 — 앞 키로 열리지 않으면 실패
      compose up -d --no-deps --force-recreate "app-$ACTIVE" > /dev/null 2>&1 || return 1
      wait_healthy "app-$ACTIVE" || return 1
      compose exec -T "app-$ACTIVE" npm run --silent secret:reseal > /dev/null ;;
    backup-db)
      # 백업이 새 비밀번호로 DB 에 닿는지 — 덤프와 같은 길(backup 컨테이너의 PGPASSWORD)로 본다.
      compose up -d --no-deps --force-recreate backup > /dev/null 2>&1 || return 1
      compose exec -T backup sh -c 'psql -X -h postgres -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc "select 1"' 2>/dev/null | grep -qx 1 ;;
    db)
      # 소유 역할은 늘 떠 있는 컨테이너가 쓰지 않는다(마이그레이션 · 복구만). 배포의 마이그레이션과 같은 길(네트워크 · 비밀번호)로
      # 새 비밀번호가 붙는지 본다. 비밀번호는 환경변수로만 넘긴다(-e PGPASSWORD 에 값을 적지 않는다)
      PGPASSWORD=$(envval POSTGRES_PASSWORD .env) compose exec -T -e PGPASSWORD backup \
        psql -X -h postgres -U "$(envval POSTGRES_USER .env)" -d "$(envval POSTGRES_DB .env)" -tAc "select 1" 2>/dev/null | grep -qx 1 ;;
  esac
}

exec 9> run/deploy.lock
flock -n 9 || { echo "배포 또는 다른 교체가 돌고 있다" >&2; exit 3; }

ACTIVE=$(envval ACTIVE "$STATE")
[ -n "$ACTIVE" ] || { echo "요청을 받는 벌이 없다(run/images.env 의 ACTIVE) — 배포 뒤에 한다" >&2; exit 2; }

OLD=$(envval "$KEY" .env)
case "$WHAT" in
  auth|data-key) NEW=$(openssl rand -base64 32) ;;
  *)    NEW=$(openssl rand -hex 24) ;;
esac
echo "$KEY 교체 시작 — 요청을 받는 벌: $ACTIVE, 수행자: $BY"

if [ -n "$ROLE_KEY" ]; then
  PGU=$(envval "$ROLE_KEY" .env)
  [ -n "$PGU" ] || { echo "$ROLE_KEY 가 비어 있다 — 먼저 배포(deploy.sh)가 역할을 만든다" >&2; exit 2; }
  if ! alter_db_password "$PGU" <<< "$NEW"; then
    record "실패(DB 역할 변경) · .env 그대로"
    alert "비밀값 교체 실패 — DB 역할 비밀번호를 바꾸지 못했다. .env 는 그대로다"
    echo "실패: DB 역할 비밀번호를 바꾸지 못했다. .env 는 바꾸지 않았다" >&2
    exit 1
  fi
fi

# 암호화 키는 앞 키를 잠시 함께 둔다 — 다시 잠그는 동안 앞 키로 연다. 끝나면 비운다
[ "$WHAT" = data-key ] && set_env DATA_ENCRYPTION_KEY_PREVIOUS <<< "$OLD"
set_env "$KEY" <<< "$NEW"

if restart_and_check; then
  if [ "$WHAT" = data-key ]; then
    set_env DATA_ENCRYPTION_KEY_PREVIOUS <<< ""
    compose up -d --no-deps --force-recreate "app-$ACTIVE" > /dev/null 2>&1 && wait_healthy "app-$ACTIVE" \
      || echo "앞 키를 비운 뒤 앱 확인이 늦다 — 상태를 직접 본다(값은 이미 새 키로 잠겼다)" >&2
  fi
  record "성공"
  echo "$KEY 교체 끝 — 확인 통과($WHAT). 기록: run/rotations/rotations.log"
  [ "$WHAT" = auth ] && echo "모든 사용자가 다시 로그인한다."
  echo "할 일: .env 오프라인 사본을 오늘 새로 만든다(05-operations \"백업\")."
  exit 0
fi

# 되돌리기 — 원래 값으로. DB 역할을 먼저 되돌려야 원래 .env 로 띄운 컨테이너가 붙는다.
echo "실패: 교체 뒤 확인을 통과하지 못했다 — 원래 값으로 되돌린다" >&2
if [ -n "$ROLE_KEY" ]; then alter_db_password "$PGU" <<< "$OLD" || echo "DB 역할 비밀번호를 되돌리지 못했다 — 직접 확인한다" >&2; fi
set_env "$KEY" <<< "$OLD"
[ "$WHAT" = data-key ] && set_env DATA_ENCRYPTION_KEY_PREVIOUS <<< ""
if restart_and_check; then
  record "실패(확인) · 원래 값으로 되돌림"
  alert "비밀값 교체 실패 — 확인을 통과하지 못해 원래 값으로 되돌렸다($KEY)"
else
  record "실패(확인) · 되돌린 뒤에도 확인 실패"
  alert "비밀값 교체 실패 — 원래 값으로 되돌렸지만 앱 확인이 실패한다($KEY). 서버를 직접 본다"
fi
exit 1
