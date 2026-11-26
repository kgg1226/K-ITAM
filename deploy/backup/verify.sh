#!/bin/sh
# 백업 검증 — 매일 05:00(KST). **읽히지 않는 덤프는 없는 것과 같다**(step-9 "백업").
#
#   1. 오늘 만든 덤프가 백업 위치(BACKUP_TARGET, env.sh)에 있는가(26시간 안)
#   2. 내려받아 목록을 읽을 수 있는가(pg_restore --list)
#   3. 크기가 바로 전 덤프의 절반 아래로 줄지 않았는가
set -eu
. /backup/env.sh

# store_list 는 "<크기> <이름>" 을 이름(곧 시각) 순으로 준다
list=$(store_list daily | tail -2)
latest=$(echo "$list" | tail -1 | awk '{print $2}')
size=$(echo "$list" | tail -1 | awk '{print $1}')
prev_size=$(if [ "$(echo "$list" | grep -c .)" -ge 2 ]; then echo "$list" | sed -n '1p' | awk '{print $1}'; fi)
if [ -z "$latest" ]; then alert "백업 검증 실패 — 백업 위치($BACKUP_TARGET)에 덤프가 하나도 없다"; exit 1; fi

# 파일 이름의 시각(UTC)으로 나이를 잰다 — ledger-daily-YYYYMMDDTHHMMSSZ.dump
# busybox date 는 이 모양을 -d 만으로 읽지 못한다. -D 로 모양을 알려 준다(못 읽으면 실패로 본다).
ts=$(echo "$latest" | sed -n 's/^ledger-daily-\([0-9]\{8\}T[0-9]\{6\}Z\)\.dump$/\1/p')
made=$(date -u -D '%Y%m%dT%H%M%SZ' -d "$ts" +%s 2>/dev/null || echo 0)
age=$(( $(date -u +%s) - made ))
if [ -z "$ts" ] || [ "$made" -eq 0 ] || [ "$age" -gt $((26 * 3600)) ]; then
  alert "백업 검증 실패 — 가장 최근 덤프($latest)가 26시간보다 오래됐거나 시각을 읽지 못했다. 어제 백업이 돌지 않았을 수 있다"
  exit 1
fi

file=/tmp/verify.dump
trap 'rm -f "$file"' EXIT
store_get "daily/$latest" "$file"
if ! pg_restore --list "$file" > /dev/null; then
  alert "백업 검증 실패 — $latest 를 읽을 수 없다(pg_restore --list)"
  exit 1
fi
if [ -n "$prev_size" ] && [ "$prev_size" -gt 0 ] && [ "$size" -lt $((prev_size / 2)) ]; then
  alert "백업 검증 경고 — $latest 가 바로 전 덤프의 절반보다 작다($size < $prev_size/2)"
  exit 1
fi
echo "백업 검증 — $latest $size bytes, 목록 읽힘"
