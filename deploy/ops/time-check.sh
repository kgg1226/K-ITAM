#!/bin/sh
# 서버 시계 점검 — 매일 05:40(KST), **호스트에서** 돈다(time-check.timer). 05-operations "시각과 날짜" · ISMS-P 2.9.6.
# 컨테이너는 호스트 시계를 그대로 쓴다. 호스트 시계가 틀리면 로그인 이력 · 변경 이력 · 백업 이름이 모두 같은 만큼 틀리고,
# 앱 안에서는 알아챌 길이 없다. 그래서 호스트의 chrony 에게 직접 묻는다(backup 컨테이너에 chrony 제어 소켓을 열지 않는다 —
# 그 소켓은 시계를 바꾸는 명령도 받는다).
#
#   sh ops/time-check.sh
#
#   동기화가 끊김(Leap status 가 Normal 이 아님 · 기준 없음) → 경보
#   오차(System time)가 TIME_WARN_SECONDS(기본 1) 초를 넘음 → 경보
#   chronyc 가 없는 곳(로컬 · CI) → 경보 없이 "확인 불가" 한 줄
#
# CHRONYC — `chronyc -n tracking` 대신 부를 명령(테스트용 — 흉내 낸 출력을 넣는다). 경보 글에는 수치와 문서 이름만 넣는다 —
# 호스트 이름 · 내부 주소 · 기준 서버 주소를 넣지 않는다(경보 머리는 ALERT_HOST).
set -eu

dir=$(dirname "$0")
warn=${TIME_WARN_SECONDS:-1}
alert() { ALERT_HOST=${ALERT_HOST:-ledger-host} sh "$dir/alert.sh" "$1" || true; }

if [ -n "${CHRONYC:-}" ]; then
  cmd=$CHRONYC
elif command -v chronyc > /dev/null 2>&1; then
  cmd='chronyc -n tracking'
else
  echo "점검 — 서버 시계: 확인 불가(chronyc 없음)"
  exit 0
fi

if ! out=$($cmd 2>/dev/null); then
  alert "서버 시계 점검 실패 — chronyd 에 닿지 못했다. 'systemctl status chronyd' 를 본다(05-operations '시각과 날짜')"
  exit 1
fi

leap=$(printf '%s\n' "$out" | sed -n 's/^Leap status[[:space:]]*:[[:space:]]*//p' | head -1)
ref=$(printf '%s\n' "$out" | sed -n 's/^Reference ID[[:space:]]*:[[:space:]]*\([0-9A-Fa-f]*\).*/\1/p' | head -1)
# "System time     : 0.000012345 seconds fast of NTP time" → 0.000012345(빠르든 느리든 크기만)
off=$(printf '%s\n' "$out" | sed -n 's/^System time[[:space:]]*:[[:space:]]*\([0-9.]*\) seconds.*/\1/p' | head -1)

if [ "$leap" != "Normal" ] || [ -z "$ref" ] || [ "$ref" = "00000000" ]; then
  alert "서버 시계 동기화가 끊겼다(Leap status: ${leap:-없음}) — 그사이 로그 시각을 믿을 수 없다. 'chronyc tracking' 을 본다(05-operations '시각과 날짜')"
  exit 1
fi
if [ -z "$off" ]; then
  alert "서버 시계 오차를 읽지 못했다 — 'chronyc tracking' 을 본다(05-operations '시각과 날짜')"
  exit 1
fi
if awk -v o="$off" -v w="$warn" 'BEGIN { exit !(o + 0 > w + 0) }'; then
  alert "서버 시계 오차 ${off}초 — 기준 ${warn}초를 넘었다. 'chronyc tracking' 을 본다(05-operations '시각과 날짜')"
  exit 1
fi
echo "점검 — 서버 시계 동기화 정상, 오차 ${off}초"
