#!/usr/bin/env bash
# 공개 버전 작업(05-operations "버전 내기와 업데이트 확인", 03-decisions 13-315 · 리뷰 R-267).
#
# main 에 병합될 때마다 CI 의 publish 작업이 부른다(저장소 변수 PUBLISH_RELEASE=true 일 때만).
# package.json 버전의 태그(vX.Y.Z)가 이미 있으면 아무것도 하지 않는다 — 버전을 올리지 않은 병합은 지나간다.
# 태그가 없으면: 업데이트 내역 파일(docs/releases/vX.Y.Z.md)을 확인 → 이미지를 빌드해 공개 저장소(ghcr.io)에 올림 →
# 저장소 릴리스(태그 생성)를 만든다. 이미지가 먼저다 — 릴리스가 보이면 이미지는 이미 있다.
#
# 쓰는 값: GITHUB_REPOSITORY · GITHUB_SHA · GITHUB_ACTOR(러너가 채움) · GH_TOKEN(이 작업의 github.token — 비밀값을 따로 두지 않는다).
# 토큰은 명령 인자에 싣지 않는다(표준 입력으로만).
set -euo pipefail

REPO=${GITHUB_REPOSITORY:?}
SHA=${GITHUB_SHA:?}
ACTOR=${GITHUB_ACTOR:?}
: "${GH_TOKEN:?}"

VERSION=$(node -p 'require("./package.json").version')
printf '%s' "$VERSION" | grep -Eq '^[0-9]{1,4}\.[0-9]{1,4}\.[0-9]{1,4}$' || { echo "package.json 버전 꼴이 아니다 — 주.부.수" >&2; exit 1; }
case "$SHA" in *[!0-9a-f]*|'') echo "커밋 꼴이 아니다" >&2; exit 1 ;; esac
TAG="v$VERSION"

if gh api "repos/$REPO/git/ref/tags/$TAG" > /dev/null 2>&1; then
  echo "$TAG 는 이미 냈다 — 할 일 없음"
  exit 0
fi

NOTES="docs/releases/$TAG.md"
[ -s "$NOTES" ] || { echo "업데이트 내역 파일이 없다 — $NOTES 를 버전 PR 에 넣는다" >&2; exit 1; }

OWNER=$(printf '%s' "${REPO%%/*}" | tr '[:upper:]' '[:lower:]')
IMAGE="ghcr.io/$OWNER/k-itam:$TAG"
docker build \
  --label "org.opencontainers.image.revision=$SHA" \
  --label "org.opencontainers.image.version=$VERSION" \
  --label "org.opencontainers.image.source=https://github.com/$REPO" \
  -t "$IMAGE" .
printf '%s' "$GH_TOKEN" | docker login ghcr.io -u "$ACTOR" --password-stdin
docker push "$IMAGE"

gh api -X POST "repos/$REPO/releases" -f tag_name="$TAG" -f target_commitish="$SHA" -f name="$TAG" -F body=@"$NOTES" > /dev/null
echo "$TAG 공개 — $IMAGE"
