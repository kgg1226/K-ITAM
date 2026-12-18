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

# 늘 표준 오류로도 남긴다 — Slack 이 막혀도 서버 로그에는 남는다.
echo "[경보] $msg" >&2
if [ -z "$url" ]; then
  echo "[경보] SLACK_WEBHOOK_URL 이 없어 Slack 으로 보내지 못했다" >&2
  exit 1
fi

# JSON 문자열로 옮긴다 — 역슬래시·따옴표·줄바꿈만 다루면 된다(글은 우리가 만든 한 줄이다).
esc=$(printf '%s' "[K-ITAM · $host] $msg" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' | tr '\n' ' ')
curl -fsS --max-time 10 -X POST -H 'content-type: application/json' \
  --data "{\"text\":\"$esc\"}" "$url" > /dev/null \
  || { echo "[경보] Slack 으로 보내지 못했다" >&2; exit 1; }
