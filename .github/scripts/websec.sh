#!/usr/bin/env bash
# 자동 웹 점검(03-decisions 13-308 ②, review R-261) — 띄워 둔 테스트 서버를 공개 웹 점검 도구(ZAP 기본 점검)로 한 번 훑고,
# 높은 위험(High)이 예외 목록 밖에 있으면 실패한다. CI(.github/workflows/ci.yml)와 로컬(verify.md "자동 웹 점검")이 같은 스크립트를 쓴다.
#
#   bash .github/scripts/websec.sh <대상 주소> <결과 폴더>
#   예: bash .github/scripts/websec.sh http://localhost:3000 websec-out
#
# - 기본 점검은 수동(passive) 점검이다 — 화면을 따라가며 응답만 보고, 공격 요청을 보내지 않는다. 운영 · 검증 서버에 돌리지 않는다.
# - 도구 이미지는 판과 digest 를 함께 고정한다(06-tech-choices "개발 도구"). 판을 올리려면 PR 로 이 줄을 바꾼다.
# - 판정은 .github/scripts/websec-gate.mjs 한 곳에 있다. 예외는 .github/websec/exceptions.tsv(이유 필수).
set -euo pipefail

ZAP_IMAGE='zaproxy/zap-stable:2.16.1@sha256:7840969c7c9fead565bf9734b12f49f6886db90b1d35b1f74d79710bbd081dab'

TARGET="${1:?대상 주소가 없습니다 — 예: http://localhost:3000}"
OUT="${2:?결과 폴더가 없습니다 — 예: websec-out}"
HERE="$(cd "$(dirname "$0")" && pwd)"

mkdir -p "$OUT"
chmod 777 "$OUT"   # 도구 컨테이너는 다른 사용자(zap)로 돈다 — 결과를 쓸 수 있어야 한다

# 종료 코드: 0 경고 없음 · 1 실패 규칙 · 2 경고만 · 3 이상은 도구 자체 오류.
# 경고 · 실패의 판정은 우리 기준(높은 위험)으로 다시 하므로 0 ~ 2 는 받고, 도구 오류만 여기서 멈춘다.
set +e
docker run --rm --network host -v "$(cd "$OUT" && pwd)":/zap/wrk:rw "$ZAP_IMAGE" \
  zap-baseline.py -t "$TARGET" -m 2 -J report.json -r report.html -s
code=$?
set -e
if [ "$code" -gt 2 ]; then
  echo "웹 점검 도구가 오류로 끝났습니다(종료 코드 $code). 점검하지 못한 것은 통과가 아닙니다." >&2
  exit 1
fi

node "$HERE/websec-gate.mjs" "$OUT/report.json" "$HERE/../websec/exceptions.tsv"
