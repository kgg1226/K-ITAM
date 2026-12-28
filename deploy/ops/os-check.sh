#!/bin/sh
# 서버 OS 새 판 확인 — 매일 05:50(KST), **호스트에서** 돈다(os-check.timer). 05-operations "서버 OS 업데이트" · 03-decisions 13-312 · ISMS-P 2.10.8.
# Amazon Linux 2023 은 저장소 판이 고정돼 있어 스스로 올라가지 않는다. 새 판이 있으면 메신저로 한 줄 알리고, 적용은 운영자가
# 매월 정기 점검 때 ops/os-update.sh 로 한다. 이 스크립트는 아무것도 설치하지 않는다.
#
#   sh ops/os-check.sh
#
#   새 판 없음                → "점검 — 서버 OS 최신 판" 한 줄
#   새 판 있음 · 처음 보는 판 → 알림 "서버 OS 새 판 · <판> · 보안 n건 · 다음 정기 점검 때 적용[ · 긴급 n]"
#   새 판 있음 · 이미 알린 판 → 알리지 않는다(마지막으로 알린 판은 OS_CHECK_STATE, 기본 배포 폴더의 run/ops/os-check.last)
#   dnf 가 없는 곳(다른 OS · 로컬 · CI) → 알림 없이 "확인 불가" 한 줄
#
# 테스트용으로 명령을 바꿔 끼운다 — OS_RELEASE_CHECK(새 판 목록, 기본 `dnf -q check-release-update`) ·
# OS_SECURITY_COUNT(인자 <판> <all|critical>, 보안 업데이트 수 한 줄. 기본은 dnf updateinfo 를 센다).
# 글에 호스트 이름 · 내부 주소 · 패키지 목록을 넣지 않는다(머리는 ALERT_HOST).
set -eu

dir=$(cd "$(dirname "$0")" && pwd)
state=${OS_CHECK_STATE:-$dir/../run/ops/os-check.last}
notice() { ALERT_HOST=${ALERT_HOST:-ledger-host} sh "$dir/alert.sh" --notice "$1"; }

if [ -n "${OS_RELEASE_CHECK:-}" ]; then
  check=$OS_RELEASE_CHECK
elif command -v dnf > /dev/null 2>&1; then
  check='dnf -q check-release-update'
else
  echo "점검 — 서버 OS 새 버전: 확인 불가(dnf 없음)"
  exit 0
fi

# 기본 보안 건수 — 새 판 저장소로 본 보안 권고 수. 읽지 못하면 빈 값(건수 없이 보낸다) [불확실 — 운영 서버에서 처음 확인, step-9-ec2 6-20]
sec_count() {
  if [ -n "${OS_SECURITY_COUNT:-}" ]; then $OS_SECURITY_COUNT "$1" "$2" 2>/dev/null || true; return; fi
  if [ "$2" = critical ]; then sev='--sec-severity=Critical'; else sev=''; fi
  dnf -q --releasever="$1" updateinfo list --security $sev 2>/dev/null | grep -c . || true
}

if ! out=$($check 2>&1); then
  # check-release-update 는 새 판이 있어도 0 이 아닌 값으로 끝나는 판이 있다 — 출력에 판이 있으면 그대로 읽는다
  case "$out" in *Version*) ;; *)
    echo "점검 — 서버 OS 새 버전: 확인 실패" >&2
    exit 1 ;;
  esac
fi

# "  Version 2023.9.20261201:" → 2023.9.20261201. 여러 판이면 맨 끝(가장 새 판)
latest=$(printf '%s\n' "$out" | sed -n 's/^[[:space:]]*Version[[:space:]]\{1,\}\([0-9A-Za-z][0-9A-Za-z._-]*\):[[:space:]]*$/\1/p' | tail -1)
if [ -z "$latest" ]; then
  echo "점검 — 서버 OS 최신 버전"
  exit 0
fi

last=$( [ -f "$state" ] && head -1 "$state" || true )
if [ "$last" = "$latest" ]; then
  echo "점검 — 서버 OS 새 버전 $latest(이미 알림)"
  exit 0
fi

all=$(sec_count "$latest" all | tr -dc '0-9')
crit=$(sec_count "$latest" critical | tr -dc '0-9')
msg="서버 OS 새 버전 · $latest"
[ -n "$all" ] && msg="$msg · 보안 ${all}건"
msg="$msg · 다음 정기 점검 때 적용"
[ -n "$crit" ] && [ "$crit" -gt 0 ] && msg="$msg · 긴급 $crit"

if notice "$msg"; then
  mkdir -p "$(dirname "$state")"
  printf '%s\n' "$latest" > "$state"
  echo "점검 — $msg"
else
  # 보내지 못하면 판을 적지 않는다 — 다음 날 다시 보낸다
  echo "점검 — 새 버전 $latest 를 알리지 못했다" >&2
  exit 1
fi
