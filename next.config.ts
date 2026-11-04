import type { NextConfig } from 'next'

const nextConfig: NextConfig = {
  // next dev 가 AI 도구 실행 시 AGENTS.md 에 안내문을 덧붙이지 않게 함.
  // 규칙은 CLAUDE.md 한 곳에만 둔다.
  agentRules: false,
}

export default nextConfig
