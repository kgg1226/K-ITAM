// 설치본의 버전 — `package.json` 의 version(03-decisions 13-138 · 리뷰 R-55). 공개 제보 이슈의 본문 끝 "— K-ITAM 판 vX.Y.Z" 에 쓴다
// (그 글은 지난 이슈를 읽는 규칙과 맞추려 그대로 둔다). 빌드 때 값이 들어간다. 올리는 규칙은 05-operations
// "버전 내기와 업데이트 확인"(13-315 · 리뷰 R-267) — 버전 PR 만 올린다.
import pkg from '@/package.json'

export const APP_VERSION: string = pkg.version
