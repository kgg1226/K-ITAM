#!/bin/sh
# 서버 OS 업데이트 적용 — 운영자가 매월 정기 점검 때 **호스트에서** 돌린다. 05-operations "서버 OS 업데이트" · 03-decisions 13-312 · ISMS-P 2.10.8.
#
#   sudo sh /srv/ledger/ops/os-update.sh            새 판 목록만 보이고 끝난다(아무것도 바꾸지 않는다)
#   sudo sh /srv/ledger/ops/os-update.sh <판>       그 판까지 올리고(dnf upgrade --releasever=<판>) 적용 기록 한 줄을 남긴다
#
# 끝나면 요청을 받는 벌 컨테이너에서 `npm run os:record` 로 "이전 판 → 새 판 · 성공/실패" 를 DB(os_update_record)에 남긴다 —
# 정기 점검 "서버 OS 업데이트" 줄이 완료 창에 그 값을 미리 채운다. 이미 최신이어도 같은 판으로 "성공" 을 남긴다(그 달 확인 기록).
# 재부팅하지 않는다. 필요하면(needs-restarting -r) 마지막 줄로 알린다 — 업무 시간 밖에 `sudo reboot`.
#
# 종료 코드: 0 적용 · 기록 모두 됨 / 1 적용 실패(기록은 "실패" 로 남김) / 2 인자 · 환경 문제 / 3 적용은 했으나 기록을 남기지 못함
#
# 테스트용으로 명령을 바꿔 끼운다 — OS_VERSION_CMD(지금 판 한 줄, 기본 `rpm -q system-release --qf %{VERSION}`) ·
# OS_UPGRADE_CMD(인자 <판>, 기본 `dnf -y upgrade --releasever=<판>`) · OS_RELEASE_CHECK(새 판 목록) ·
# OS_RECORD_CMD(인자 --result … --from … --to …, 기본 요청을 받는 벌 컨테이너의 `npm run os:record`) · OS_REBOOT_CHECK(재부팅 필요면 0 이 아닌 값).
set -eu

cd "$(dirname "$0")/.."
target=${1:-}
# 판 꼴 — core/domain/os-update.ts 의 OS_VERSION 과 같다. 이 값은 명령 인자로만 넘긴다
valid() { printf '%s' "$1" | grep -Eq '^[0-9A-Za-z][0-9A-Za-z._-]{0,63}$'; }

if [ -n "${OS_VERSION_CMD:-}" ]; then now() { $OS_VERSION_CMD; }
elif command -v rpm > /dev/null 2>&1 && command -v dnf > /dev/null 2>&1; then now() { rpm -q system-release --qf '%{VERSION}'; }
else
  echo "dnf 가 없는 서버다 — 그 OS 의 업데이트 명령으로 적용하고 정기 점검 완료 메모에 버전을 적는다(05-operations \"서버 OS 업데이트\")" >&2
  exit 2
fi

if [ -z "$target" ]; then
  echo "지금 버전: $(now)"
  ${OS_RELEASE_CHECK:-dnf -q check-release-update} || true
  echo "적용하려면 버전을 붙여 다시 돌린다 — sudo sh /srv/ledger/ops/os-update.sh <버전>"
  exit 0
fi
valid "$target" || { echo "버전 형식이 아니다: 영숫자 · 점 · 하이픈 · 밑줄 64자까지" >&2; exit 2; }

before=$(now)
valid "$before" || { echo "지금 판을 읽지 못했다" >&2; exit 2; }

result=OK
if [ -n "${OS_UPGRADE_CMD:-}" ]; then $OS_UPGRADE_CMD "$target" || result=FAIL
else dnf -y upgrade --releasever="$target" || result=FAIL
fi
after=$(now)
# 실패면 적용하려던 판을 남긴다. 성공인데 판을 못 읽으면 적용하려던 판으로 본다
if [ "$result" = FAIL ] || ! valid "$after"; then after=$target; fi

record() {
  if [ -n "${OS_RECORD_CMD:-}" ]; then $OS_RECORD_CMD "$@"; return; fi
  active=$( [ -f run/images.env ] && sed -n 's/^ACTIVE=//p' run/images.env | tail -1 || true )
  case "$active" in blue|green) ;; *) return 1 ;; esac
  docker compose --env-file .env --env-file run/images.env -f compose.yml \
    exec -T "app-$active" npm run --silent os:record -- "$@"
}

code=0
if record --result "$result" --from "$before" --to "$after"; then
  echo "적용 기록을 남겼다 — $before → $after · $( [ "$result" = OK ] && echo 성공 || echo 실패 )"
else
  echo "적용 기록을 남기지 못했다 — 그 달 정기 점검 줄이 \"적용 기록 없음\" 으로 보인다. 완료 기록 메모에 $before → $after 를 적는다" >&2
  code=3
fi

if [ "$result" = FAIL ]; then
  echo "적용에 실패했다 — 위 dnf 출력을 본다. 서버는 $before 그대로일 수 있다" >&2
  exit 1
fi

# 재부팅 필요 — needs-restarting -r 은 필요하면 1 로 끝난다(dnf-utils). 없으면 묻지 않는다
need=0
if [ -n "${OS_REBOOT_CHECK:-}" ]; then $OS_REBOOT_CHECK > /dev/null 2>&1 || need=1
elif command -v needs-restarting > /dev/null 2>&1; then needs-restarting -r > /dev/null 2>&1 || need=1
fi
[ "$need" = 1 ] && echo "재부팅이 필요합니다 — 업무 시간 밖에 sudo reboot(컨테이너는 다시 뜬다)"
exit "$code"
