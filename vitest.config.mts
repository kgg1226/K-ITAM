import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// service 테스트가 DATABASE_URL 을 필요로 한다. 없으면 조용히 넘어간다.
// 확장자가 .mts 인 이유 — .ts 로 두면 CommonJS 로 읽혀 import.meta 를 쓸 수 없다.
try {
  process.loadEnvFile('.env')
} catch {
  // 환경변수로 이미 주입된 경우
}

export default defineConfig({
  test: {
    environment: 'node',
    include: ['{app,core,modules,tests}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '.next/**', 'tests/e2e/**'],
  },
  resolve: {
    alias: { '@': resolve(import.meta.dirname, '.') },
  },
})
