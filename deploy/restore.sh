#!/usr/bin/env bash
# 복구 한 명령(05-operations "장애별 복구"). **리허설과 실제 복구가 같은 스크립트를 쓴다** — 대상만 다르다.
# 경로가 갈리면 리허설이 실제 복구를 증명하지 못한다(step-9 "복구 리허설").
#
#   bash restore.sh rehearsal <덤프> [수행자]      버리는 postgres 컨테이너에 되살리고 확인값과 기록을 남긴다
#   bash restore.sh live      <덤프> --yes         운영 DB 를 덤프로 되돌린다. 앱을 멈추고 되살린 뒤 다시 띄운다
#
# <덤프> 는 서버의 파일(run/dumps/…), 백업 위치의 덤프(backup:daily/<이름> — 어느 BACKUP_TARGET 이든 backup 컨테이너가
# env.sh 의 store_get 으로 꺼낸다), 또는 S3 주소(s3://…, BACKUP_TARGET=s3 일 때).
#
# 리허설 기록이 ISMS-P 2.9.3(백업 및 복구관리)의 증적이다. 날짜·쓴 덤프·걸린 시간·확인한 값·수행자·결과를
# 적는다. **행 수와 시각만 적고 개인정보는 적지 않는다.** 기록은 run/rehearsals/ 에 남는다.
set -euo pipefail

cd "$(dirname "$0")"
MODE=${1:?rehearsal 또는 live}
SRC=${2:?덤프를 적는다}
BY=${3:-${SUDO_USER:-$(id -un)}}
# 운영과 같은 이미지 — compose.yml 의 postgres 서비스 줄을 읽는다(13-406 · 리뷰 R-359, 버전을 두 곳에 적지 않는다)
PG_IMAGE=$(awk '/^  postgres:/ { on = 1; next } on && /^  [^ ]/ { exit } on && $1 == "image:" { print $2; exit }' compose.yml)
case "$PG_IMAGE" in
  postgres:*) ;;
  *) echo "compose.yml 의 postgres 서비스에서 이미지를 읽지 못했다 — 복구를 중단한다" >&2; exit 2 ;;
esac
envval() { sed -n "s/^$1=//p" .env | tail -1; }
# COMPOSE_OVERRIDE — 검증용 덧붙임 Compose 파일(S3 호환 저장소 주소 등). 운영에서는 쓰지 않는다.
compose() { docker compose --env-file .env --env-file run/images.env -f compose.yml ${COMPOSE_OVERRIDE:+-f "$COMPOSE_OVERRIDE"} "$@"; }
alert() { sh ./ops/alert.sh "$1" || true; }

started=$(date -u +%s)
stamp=$(date -u +%Y%m%dT%H%M%SZ)
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT

# 1 · 덤프를 손에 쥔다.
dump="$work/restore.dump"
case "$SRC" in
  backup:*) compose exec -T backup sh -c '. /backup/env.sh; store_get "$0" -' "${SRC#backup:}" > "$dump" ;;
  s3://*)   compose exec -T backup sh -c '. /backup/env.sh; store_get "$0" -' "$SRC" > "$dump" ;;
  *)      cp "$SRC" "$dump" ;;
esac
sha=$(sha256sum "$dump" | cut -d' ' -f1)
size=$(wc -c < "$dump")
echo "덤프: $SRC ($size bytes, sha256 ${sha:0:16}…)"

# 덤프의 권한(GRANT)은 되살리지 않는다(--no-acl) — 역할 이름은 설치마다 다르고, 리허설 컨테이너에는 그 역할이 없다.
# 운영 복구는 되살린 뒤 ops/db-roles.sh 로 앱 · 백업 역할 권한을 다시 붙이고 확인한다(13-268).

# 확인값 — 되살린 DB 가 "어느 시점까지 돌아왔는지" 를 말해 준다. 행 수는 추정치가 아니라 실제로 센다.
CHECK_SQL="
SELECT 'migrations', count(*)::text FROM _prisma_migrations WHERE finished_at IS NOT NULL
UNION ALL SELECT 'last_migration', max(migration_name) FROM _prisma_migrations
UNION ALL SELECT 'latest_asset_event', coalesce(max(occurred_at)::text, '(없음)') FROM asset_event
UNION ALL SELECT 'table:' || table_name,
  (xpath('/row/c/text()', query_to_xml(format('SELECT count(*) AS c FROM public.%I', table_name), false, true, '')))[1]::text
  FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
ORDER BY 1"

if [ "$MODE" = rehearsal ]; then
  # 2 · 버리는 postgres 를 띄운다. 운영 네트워크·볼륨과 닿지 않는다.
  name="ledger-rehearsal-$stamp"
  pw=$(openssl rand -hex 16)
  docker run -d --rm --name "$name" -e POSTGRES_PASSWORD="$pw" -e POSTGRES_USER=ledger -e POSTGRES_DB=ledger "$PG_IMAGE" > /dev/null
  trap 'docker stop "$name" > /dev/null 2>&1 || true; rm -rf "$work"' EXIT
  for _ in $(seq 1 60); do docker exec "$name" pg_isready -U ledger -d ledger -q && break; sleep 1; done
  sleep 2 # 초기화 스크립트가 끝나고 다시 뜨는 틈
  for _ in $(seq 1 30); do docker exec "$name" pg_isready -U ledger -d ledger -q && break; sleep 1; done

  # 3 · 되살린다. 오류가 하나라도 나면 실패다.
  if ! docker exec -i "$name" pg_restore --no-owner --no-acl --exit-on-error -U ledger -d ledger < "$dump"; then
    result=실패
  else
    checks=$(docker exec "$name" psql -U ledger -d ledger -At -F ' | ' -c "$CHECK_SQL")
    result=성공
  fi
  took=$(( $(date -u +%s) - started ))

  # 4 · 기록 — 2.9.3 증적.
  mkdir -p run/rehearsals
  rec="run/rehearsals/restore-rehearsal-$stamp.md"
  {
    echo "# 복구 리허설 기록 — $stamp"
    echo
    echo "| 칸 | 값 |"
    echo "|---|---|"
    echo "| 날짜(UTC) | $(date -u -d "@$started" '+%Y-%m-%d %H:%M:%S') |"
    echo "| 수행자 | $BY |"
    echo "| 쓴 덤프 | \`$SRC\` |"
    echo "| 덤프 크기·해시 | $size bytes · sha256 \`$sha\` |"
    echo "| 대상 | 버리는 컨테이너($PG_IMAGE) — 운영 DB 와 닿지 않음 |"
    echo "| 걸린 시간 | ${took}초 |"
    echo "| 결과 | **$result** |"
    echo
    echo "## 확인한 값 — 행 수·시각만(개인정보 없음)"
    echo
    echo '```'
    echo "${checks:-(되살리지 못해 확인값 없음)}"
    echo '```'
  } > "$rec"
  echo "기록: $rec"
  cat "$rec"
  [ "$result" = 성공 ] || { alert "복구 리허설 실패 — $SRC 를 되살리지 못했다. 기록: $rec"; exit 1; }
  exit 0
fi

if [ "$MODE" = live ]; then
  [ "${3:-}" = --yes ] || { echo "운영 DB 를 덮어쓴다. 정말이면 끝에 --yes 를 붙인다" >&2; exit 2; }
  PGU=$(envval POSTGRES_USER); PGD=$(envval POSTGRES_DB)
  active=$(sed -n 's/^ACTIVE=//p' run/images.env | tail -1)
  before="run/dumps/before-restore-$stamp.dump"
  # 되살리기 직전의 모습을 하나 더 남긴다 — 되살리기가 잘못되면 여기로 돌아간다.
  compose exec -T postgres pg_dump -Fc -U "$PGU" -d "$PGD" > "$before"
  db_roles() { # 앱 · 백업 역할 권한을 다시 붙인다(deploy.sh 와 같다). 값은 환경변수, SQL 은 표준 입력
    local k
    for k in POSTGRES_USER POSTGRES_DB DB_APP_USER DB_APP_PASSWORD DB_BACKUP_USER DB_BACKUP_PASSWORD; do export "$k=$(envval "$k")"; done
    sh ./ops/db-roles.sh sql | compose exec -T postgres psql -X -q -v ON_ERROR_STOP=1 -U "$PGU" -d "$PGD" > /dev/null
  }
  APPU=$(envval DB_APP_USER)
  # 앱 역할: 기록 표(db-roles.sh 와 같은 여섯 — 그 판 덤프에 있는 것만)는 INSERT · SELECT 만, 일반 표(app_setting)는 쓰기 가능, 정리 함수 실행 가능 — 하나라도 어긋나면 'bad'
  ROLE_CHECK_SQL="
SELECT CASE WHEN
  NOT bool_or(has_table_privilege('$APPU', 'public.' || t, 'UPDATE') OR has_table_privilege('$APPU', 'public.' || t, 'DELETE'))
  AND bool_and(has_table_privilege('$APPU', 'public.' || t, 'INSERT'))
  AND has_table_privilege('$APPU', 'public.app_setting', 'UPDATE')
  AND has_function_privilege('$APPU', 'public.ledger_purge_log(text, timestamp)', 'EXECUTE')
  THEN 'ok' ELSE 'bad' END
  FROM unnest(ARRAY['asset_event', 'change_log', 'login_log', 'deploy_record', 'os_update_record', 'pi_access_log']) AS t
  WHERE to_regclass('public.' || t) IS NOT NULL"
  load() { # 덤프 하나를 운영 DB 에 통째로 넣는다
    compose exec -T postgres psql -U "$PGU" -d postgres -v ON_ERROR_STOP=1 -q \
      -c "DROP DATABASE \"$PGD\" WITH (FORCE)" -c "CREATE DATABASE \"$PGD\" OWNER \"$PGU\"" &&
    compose exec -T postgres pg_restore --no-owner --no-acl --exit-on-error -U "$PGU" -d "$PGD" < "$1"
  }
  # 쓰기가 들어오지 않게 앱을 멈춘다. 두 벌 모두. **이후 무슨 일이 있어도 요청을 받는 벌을 다시 띄운다.**
  compose stop app-blue app-green || true
  trap '[ -n "$active" ] && compose up -d --no-deps "app-$active" > /dev/null 2>&1; rm -rf "$work"' EXIT

  # 되살린 DB 가 앱의 DB 인지 확인한다 — 마이그레이션 표가 없으면 빈 덤프였거나 다른 DB 다.
  # 확인 — 되살린 DB 가 앱의 DB 인지(마이그레이션 표가 없으면 빈 덤프였거나 다른 DB 다), 역할 권한이 다시 붙었는지
  if load "$dump" && db_roles &&
     checks=$(compose exec -T postgres psql -U "$PGU" -d "$PGD" -v ON_ERROR_STOP=1 -At -F ' | ' -c "$CHECK_SQL") &&
     role=$(compose exec -T postgres psql -U "$PGU" -d "$PGD" -v ON_ERROR_STOP=1 -At -c "$ROLE_CHECK_SQL") &&
     [ "$role" = ok ]; then
    echo "$checks"
    echo "역할 권한 확인: $role"
    alert "운영 DB 를 덤프($SRC)로 되살렸다($(( $(date -u +%s) - started ))초). 되살리기 직전 모습은 $before"
    echo "되살림 끝 — $(( $(date -u +%s) - started ))초"
    exit 0
  fi
  echo "되살린 DB 가 확인을 통과하지 못했다 — 직전 모습($before)으로 돌아간다" >&2
  if load "$before" && db_roles; then
    alert "운영 DB 복구 실패 — $SRC 를 되살렸으나 확인을 통과하지 못해 직전 모습으로 돌아갔다"
  else
    alert "운영 DB 복구 실패 — 직전 모습으로도 돌아가지 못했다. 수동 복구가 필요하다($before)"
  fi
  exit 1
fi

echo "모드는 rehearsal 또는 live 다" >&2
exit 2
