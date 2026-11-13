#!/usr/bin/env bash
# 이 푸시를 배포할지 정한다(05-operations "배포", review R-17).
#
#   bash .github/scripts/release-gate.sh <푸시 전 머리> <푸시 후 머리>
#
# 문서만 바뀐 푸시는 배포하지 않는다. 리뷰 문서와 결정 기록은 main 에 자주 올라오는데, 그때마다 배포하면
# 동작이 같은 이미지가 저장소의 세 자리(08-cloud)를 채워 되돌릴 이미지가 밀려난다.
#
# - 문서는 docs/** 와 *.md 다. 그 밖의 파일이 하나라도 바뀌면 배포한다. deploy/ 의 스크립트와 설정은 문서가 아니다.
# - 푸시 전체를 본다 — 푸시 전 머리와 푸시 후 머리 사이에서 바뀐 파일 전부. 마지막 커밋만 보지 않는다.
# - **판정할 수 없으면 배포한다**(07-pitfalls 56). 건너뛰어 코드 변경을 놓치는 쪽이 더 나쁘다.
#   그래서 이 스크립트는 어떤 경우에도 실패로 끝나지 않고, "배포하지 않는다" 는 한 곳에서만 낸다.
#
# 결과는 GITHUB_OUTPUT 에 deploy=true|false 로 쓴다(없으면 표준 출력). 이유는 표준 출력에 한 줄로 남긴다.
set -u

before=${1:-}
after=${2:-}

decide() { # decide <true|false> <이유>
  # GITHUB_OUTPUT 이 없을 때 /dev/stdout 에 덧붙이지 않는다 — 표준 출력이 소켓이면 그 줄이 조용히 사라진다(07-pitfalls 66).
  if [ -n "${GITHUB_OUTPUT:-}" ]; then echo "deploy=$1" >> "$GITHUB_OUTPUT"; else echo "deploy=$1"; fi
  echo "$2"
  exit 0
}

[ -n "$before" ] && [ -n "$after" ] || decide true "판정할 수 없다 — 푸시 전·후 머리를 받지 못했다. 배포한다"
case "$before" in *[!0]*) ;; *) decide true "판정할 수 없다 — 푸시 전 머리가 없다(새 가지). 배포한다" ;; esac
git cat-file -e "$before^{commit}" 2> /dev/null \
  || decide true "판정할 수 없다 — 푸시 전 머리를 찾지 못했다(강제 푸시이거나 받아 오지 못했다). 배포한다"
git cat-file -e "$after^{commit}" 2> /dev/null \
  || decide true "판정할 수 없다 — 푸시 후 머리를 찾지 못했다. 배포한다"

# 이름을 바꾼 파일은 옛 이름과 새 이름을 둘 다 본다(--no-renames). 그러지 않으면 스크립트를 docs/ 아래의
# .md 로 옮긴 푸시가 "문서만" 으로 보인다 — 실제로는 스크립트 하나가 사라졌다.
list=$(mktemp) || decide true "판정할 수 없다 — 임시 파일을 만들지 못했다. 배포한다"
trap 'rm -f "$list"' EXIT
git diff --no-renames --name-only -z "$before" "$after" > "$list" 2> /dev/null \
  || decide true "판정할 수 없다 — 두 머리를 비교하지 못했다. 배포한다"

total=0
other=0
first=
while IFS= read -r -d '' path; do
  total=$((total + 1))
  case "$path" in
    docs/* | *.md) ;;
    *) other=$((other + 1)); [ -n "$first" ] || first=$path ;;
  esac
done < "$list"

[ "$total" -gt 0 ] || decide true "판정할 수 없다 — 바뀐 파일이 없다. 배포한다"
[ "$other" -eq 0 ] || decide true "배포한다 — 바뀐 파일 ${total}개 가운데 문서가 아닌 것이 ${other}개다(예: $first)"
decide false "문서만 바뀌어 배포하지 않음 — 바뀐 파일 ${total}개가 모두 docs/** 또는 *.md 다"
