#!/bin/sh
# DB 덤프 → 백업 위치(BACKUP_TARGET — S3 다른 리전 또는 붙인 볼륨, env.sh). 매일 04:00(KST). **실패하면 즉시 알리고 재시도하지 않는다** —
# 조용히 다시 시도하면 며칠째 백업이 없는 것을 모른 채 지나간다(05-operations "백업").
#
#   sh /backup/backup.sh daily
set -eu
. /backup/env.sh

kind=${1:-daily}
stamp=$(date -u +%Y%m%dT%H%M%SZ)
file=/tmp/ledger-$kind-$stamp.dump
trap 'rm -f "$file"' EXIT

if ! pg_dump -Fc -U "$POSTGRES_USER" -d "$POSTGRES_DB" -f "$file"; then
  alert "백업 실패 — pg_dump 가 실패했다($kind). 재시도하지 않는다. 오늘 덤프가 없다"
  exit 1
fi
if ! store_put "$file" "$kind/$(basename "$file")"; then
  alert "백업 실패 — 덤프를 백업 위치($BACKUP_TARGET)로 보내지 못했다($kind). 재시도하지 않는다. 오늘 덤프가 서버 밖에 없다"
  exit 1
fi
echo "백업 — $kind $(basename "$file") $(wc -c < "$file") bytes → $BACKUP_TARGET"
# 백업 신호(13-287 · 리뷰 R-241) — 덤프가 백업 위치에 올라간 뒤에만. 주소가 없으면 아무것도 하지 않고, 실패해도 백업 결과를 바꾸지 않는다
sh /backup/heartbeat.sh backup || true
# 30일 지난 덤프를 지운다(local — s3 는 버킷 수명 주기 규칙이 맡는다, 05-operations "백업")
store_prune daily 30
store_prune predeploy 30
