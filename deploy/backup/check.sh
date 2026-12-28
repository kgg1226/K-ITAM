#!/bin/sh
# 매일 05:30(KST) — 디스크와 인증서. 둘 다 1인 운영에서 조용히 터진다(05-operations "장애별 복구").
#
#   디스크 80% 이상 → 경보
#   서버 인증서 남은 날이 CERT_WARN_DAYS(기본 30) 아래 → 경보. 사설 인증서는 알려 주는 곳이 없다(step-9 Q1)
#   용량 한 줄 → CAPACITY_LOG(05-operations "장애 기록", 03-decisions 13-273, review R-223)
set -eu
# BACKUP_HOME 은 테스트만 바꾼다(tests/arch/deploy.test.ts) — 컨테이너에서는 /backup
. "${BACKUP_HOME:-/backup}/env.sh"

# 컨테이너의 / 는 호스트 디스크 위의 overlay 다 — 사용률은 호스트 디스크의 것이다.
used=$(df -P / | awk 'NR==2 {gsub("%","",$5); print $5}')
if [ "$used" -ge "${DISK_WARN_PERCENT:-80}" ]; then
  alert "디스크 ${used}% — 로그·만료 파일을 정리한다(05-operations '디스크 가득')"
fi

# 용량 추이 — 매일 한 줄: 날짜(KST) | 디스크 사용률 % | DB 크기(바이트) | 마지막 백업 파일 크기(바이트). 읽지 못한 칸은 ?
# 80% 를 넘는 날에만 아는 대신, 늘어나는 속도를 보고 디스크를 늘릴 때를 미리 정한다. 지우지 않는다(한 해 365줄).
if [ -n "${CAPACITY_LOG:-}" ]; then
  db=$(psql -U "$POSTGRES_USER" -d "$POSTGRES_DB" -tAc 'select pg_database_size(current_database())' 2>/dev/null | tr -dc '0-9') || db=
  last=$(store_list daily 2>/dev/null | tail -1 | awk '{print $1}' | tr -dc '0-9') || last=
  { mkdir -p "$(dirname "$CAPACITY_LOG")" \
    && printf '%s | %s | %s | %s\n' "$(date +%Y-%m-%d)" "${used:-?}" "${db:-?}" "${last:-?}" >> "$CAPACITY_LOG"; } 2>/dev/null \
    || echo "용량 기록을 남기지 못했다(CAPACITY_LOG)" >&2
fi

cert=${CERT_FILE:-/certs/server.crt}
if [ -f "$cert" ]; then
  end=$(openssl x509 -in "$cert" -noout -enddate | cut -d= -f2)
  left=$(( ( $(date -u -d "$(echo "$end" | sed 's/ GMT$//')" +%s 2>/dev/null || echo 0) - $(date -u +%s) ) / 86400 ))
  if [ "$left" -lt "${CERT_WARN_DAYS:-30}" ]; then
    alert "서버 인증서 만료까지 ${left}일 — 자동 갱신이 멈췄다. acme 컨테이너 로그를 본다(deploy/README \"인증서 갱신\")"
  fi
  echo "점검 — 디스크 ${used}%, 인증서 남은 날 ${left}"
else
  alert "서버 인증서 파일을 찾지 못했다($cert)"
fi
