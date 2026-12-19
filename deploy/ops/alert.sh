#!/bin/sh
# 운영 경보를 Slack 웹훅으로 보낸다(step-9 Q5). **운영 경보만** — 백업·검증 실패, 디스크, 인증서, 배포 실패·복귀.
# 사람 이름·이메일이 들어가는 알림(만료 알림 등)은 보내지 않는다. 그것은 화면에서만 본다 —
# 내보내면 Slack 이 개인정보 수탁자가 된다(06-tech-choices 와 같은 기준).
#
#   sh ops/alert.sh "<한 줄>"
#
# 웹훅 주소는 비밀이다. 환경변수 SLACK_WEBHOOK_URL 에서, 없으면 배포 폴더의 .env 에서 읽는다.
# 주소를 출력하거나 로그에 남기지 않는다(절대 규칙 9 의 취지).
set -eu

msg=${1:?보낼 글을 적는다}
# ALERT_HOST — 경보 머리에 붙일 이름. 호스트에서 부를 때(서버 시계 점검)는 EC2 기본 이름(내부 IP 가 들어 있다) 대신 이것을 쓴다.
host=${ALERT_HOST:-$(hostname 2>/dev/null || echo '?')}
url=${SLACK_WEBHOOK_URL:-}
if [ -z "$url" ] && [ -f "$(dirname "$0")/../.env" ]; then
  url=$(sed -n 's/^SLACK_WEBHOOK_URL=//p' "$(dirname "$0")/../.env" | tail -1)
fi

# 경보 기록(05-operations "장애 기록", 03-decisions 13-273, review R-223) — 보낼 때마다 서버 파일에 한 줄을 덧붙인다.
# 메신저 보존 기간과 상관없이 "언제 무슨 경보가 났는지" 가 서버에 남는다. 지우지 않는다(한 해 수백 줄).
#   위치: ALERT_LOG, 없으면 배포 폴더의 run/ops/alerts.log(run/ 이 있는 서버에서만 — 저장소에서 시험할 때는 쓰지 않는다).
#         backup 컨테이너는 compose.yml 이 ALERT_LOG 와 run/ops 마운트를 준다 — 호스트 스크립트와 같은 파일이다.
#   한 줄: 시각(UTC) | 호스트 | 결과(보냄 · 보내지 못함 · 웹훅 없음) | 경보 글
#   남기지 않는 것: 웹훅 주소(이 줄에 넣지 않는다), 내부 IP(글 속 IPv4 는 가린다). 호스트는 ALERT_HOST 만 쓴다 — EC2 기본 이름에 내부 IP 가 있다.
#   기록에 실패해도 경보 발송은 그대로 한다.
log=${ALERT_LOG:-}
if [ -z "$log" ] && [ -d "$(dirname "$0")/../run" ]; then
  log="$(dirname "$0")/../run/ops/alerts.log"
fi
# 가림 — 글 속 IPv4(10.0.1.23)와 EC2 기본 호스트 이름 꼴(ip-10-0-1-23)을 [IP] 로 바꾼다.
# 서버 기록 줄과 Slack 으로 보내는 글이 같이 쓴다 — 회사 밖 메신저로 내부 IP 가 나가지 않게(13-277 · 리뷰 R-227).
mask() { sed -E -e 's/ip-[0-9]{1,3}(-[0-9]{1,3}){3}/[IP]/g' -e 's/[0-9]{1,3}(\.[0-9]{1,3}){3}/[IP]/g'; }
record() {
  [ -n "$log" ] || return 0
  line=$(printf '%s | %s | %s | %s' "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "${ALERT_HOST:--}" "$1" "$msg" \
    | tr '\n' ' ' | mask)
  { mkdir -p "$(dirname "$log")" && printf '%s\n' "$line" >> "$log"; } 2>/dev/null || true
}

# 늘 표준 오류로도 남긴다 — Slack 이 막혀도 서버 로그에는 남는다.
echo "[경보] $msg" >&2
if [ -z "$url" ]; then
  record "웹훅 없음"
  echo "[경보] SLACK_WEBHOOK_URL 이 없어 Slack 으로 보내지 못했다" >&2
  exit 1
fi

# JSON 문자열로 옮긴다 — 역슬래시·따옴표·줄바꿈만 다루면 된다(글은 우리가 만든 한 줄이다).
esc=$(printf '%s' "[K-ITAM · $host] $msg" | tr '\n' ' ' | mask | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g')
if curl -fsS --max-time 10 -X POST -H 'content-type: application/json' \
  --data "{\"text\":\"$esc\"}" "$url" > /dev/null 2>&1; then
  record "보냄"
else
  record "보내지 못함"
  echo "[경보] Slack 으로 보내지 못했다" >&2
  exit 1
fi
