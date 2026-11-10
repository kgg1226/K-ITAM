#!/bin/sh
# DB 덤프 → S3(다른 리전). 매일 04:00(KST). **실패하면 즉시 알리고 재시도하지 않는다** —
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
if ! s3 cp --only-show-errors "$file" "$BACKUP_S3_URI/$kind/$(basename "$file")"; then
  alert "백업 실패 — 덤프를 S3 로 보내지 못했다($kind). 재시도하지 않는다. 오늘 덤프가 다른 리전에 없다"
  exit 1
fi
echo "백업 — $kind $(basename "$file") $(wc -c < "$file") bytes → S3"
