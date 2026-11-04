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
}

export default nextConfig
