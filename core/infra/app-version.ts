// 설치본의 판 — `package.json` 의 version(03-decisions 13-138 · 리뷰 R-55). 공개 제보 이슈의 본문 끝 "— K-ITAM 판 vX.Y.Z" 에 쓴다.
// 빌드 때 값이 들어간다. 판을 올리는 규칙은 아직 없다(05-questions R55-2 "지금 사실").
import pkg from '@/package.json'

export const APP_VERSION: string = pkg.version
