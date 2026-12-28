#!/bin/sh
# 감시 서비스로 보내는 신호(03-decisions 13-287 · 리뷰 R-241, 05-operations "스케줄 작업" · "외부 연동" · "감시 신호가 끊겼을 때").
# 서버가 밖으로 보내기만 한다 — 감시 서비스가 서버에 접속하지 않으므로 허용 IP 결정(13-243)은 그대로다.
# 신호가 끊기면 감시 서비스가 메일 · 메신저로 알린다. 어느 서비스인지, 받을 곳은 설치처가 그 서비스에서 정한다(13-281).
#
#   sh heartbeat.sh up       가동 신호 — backup 컨테이너 crontab 5분마다. nginx 를 거친 /api/health 가 ok 일 때만 보낸다
#                            (nginx · 인증서 · 앱 · DB 를 함께 본다). 하나라도 안 되면 보내지 않는다 — 감시 서비스가 "끊김" 으로 잡는다.
#   sh heartbeat.sh backup   백업 신호 — backup.sh 가 덤프를 백업 위치에 올린 뒤에만 부른다.
#
# 주소는 HEARTBEAT_URL(가동) · BACKUP_HEARTBEAT_URL(백업). 환경변수에서, 없으면 배포 폴더의 .env 에서 읽는다.
# **비어 있으면 아무것도 하지 않는다.** https:// 만 받는다.
# 주소는 비밀처럼 다룬다(감시 서비스 주소에 열쇠가 들어 있다) — 출력하지 않고, 경보 · 로그에 남기지 않는다(절대 규칙 9 의 취지).
# **늘 0 으로 끝난다** — 신호가 실패해도 백업 · 앱에 영향이 없다. 시간 제한은 짧게(5초), 다시 보내지 않는다.
# 보내는 것은 빈 요청 하나뿐이다 — 개인정보 · 호스트 이름 · 버전을 담지 않는다.
set -u

kind=${1:-}
case "$kind" in
  up) var=HEARTBEAT_URL ;;
  backup) var=BACKUP_HEARTBEAT_URL ;;
  *) echo "[신호] 쓰는 법: heartbeat.sh up|backup" >&2; exit 0 ;;
esac

envfile="$(dirname "$0")/../.env"
fromenv() { [ -f "$envfile" ] && sed -n "s/^$1=//p" "$envfile" | tail -1 || true; }
url=$(eval "printf '%s' \"\${$var:-}\"")
[ -n "$url" ] || url=$(fromenv "$var")
[ -n "$url" ] || exit 0
case "$url" in
  https://*) ;;
  *) echo "[신호] $var 는 https:// 로 시작해야 한다 — 보내지 않았다" >&2; exit 0 ;;
esac

if [ "$kind" = up ]; then
  host=${LEDGER_HOST:-}
  [ -n "$host" ] || host=$(fromenv LEDGER_HOST)
  if [ -z "$host" ]; then
    echo "[신호] LEDGER_HOST 가 없어 가동 확인을 하지 못했다 — 가동 신호를 보내지 않았다" >&2
    exit 0
  fi
  # 같은 Compose 망의 nginx 로 바로 붙되, 이름 · 인증서 확인은 접속 주소(LEDGER_HOST) 그대로 한다
  via=${HEARTBEAT_VIA:-nginx:443}
  if ! curl -fsS --max-time 5 -o /dev/null --connect-to "$host:443:$via" "https://$host/api/health" > /dev/null 2>&1; then
    echo "[신호] 가동 확인 실패(nginx · 인증서 · 앱 · DB 중 하나) — 가동 신호를 보내지 않았다" >&2
    exit 0
  fi
fi

if ! curl -fsS --max-time 5 -o /dev/null "$url" > /dev/null 2>&1; then
  echo "[신호] 감시 서비스로 보내지 못했다($kind) — 다시 보내지 않는다" >&2
fi
exit 0
