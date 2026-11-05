import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// DB 가 필요한 테스트(*.db.test.ts)는 여기서 뺀다. npm run test:db 로 따로 돌린다.
// 섞어 돌리면 DB 없는 환경에서 전부 빨개진다.
export default defineConfig({
  test: {
    environment: 'node',
    include: ['{app,core,modules,tests}/**/*.test.{ts,tsx}'],
    exclude: ['**/node_modules/**', '.next/**', 'tests/e2e/**', '**/*.db.test.ts'],
  },
  resolve: {
    alias: { '@': resolve(import.meta.dirname, '.') },
  },
})
