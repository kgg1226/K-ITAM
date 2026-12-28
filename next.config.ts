import path from 'node:path'
import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // next dev 가 AI 도구 실행 시 AGENTS.md 에 안내문을 덧붙이지 않게 함.
  // 규칙은 CLAUDE.md 한 곳에만 둔다.
  agentRules: false,

  // 프로젝트 밖(상위 폴더)에 package-lock.json 이 있으면 Turbopack 이
  // 작업 폴더 범위를 그쪽으로 넓히려 하면서 경고를 낸다. 여기로 못박는다.
  turbopack: {
    root: path.join(__dirname),
  },

  experimental: {
    // 첨부 본문 상한(03-flows 16 · 03-decisions 13-176 ①). proxy.ts 가 /api 를 지나며 본문을 이 크기까지만 담는다 —
    // 기본값 10MB 면 양식 머리 때문에 상한과 같은 10MB 파일도 잘린다. 값은 nginx 의 `client_max_body_size 11m`
    // (deploy/nginx · 05-operations)과 같다. 첨부 api 의 ATTACHMENT_BODY_MAX_BYTES 도 같은 값이다(그 테스트가 셋을 맞춰 본다).
    proxyClientMaxBodySize: 11 * 1024 * 1024,
  },
}

export default nextConfig
