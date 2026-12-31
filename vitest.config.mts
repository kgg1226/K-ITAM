import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

const alias = { '@': resolve(import.meta.dirname, '.') }
const exclude = ['**/node_modules/**', '.next/**', 'tests/e2e/**', '**/*.db.test.ts']

// DB 가 필요한 테스트(*.db.test.ts)는 여기서 뺀다. npm run test:db 로 따로 돌린다.
// 섞어 돌리면 DB 없는 환경에서 전부 빨개진다.
// 구조 테스트(tests/arch)는 저장소의 파일 전체를 읽으므로 제한 시간을 15초로 둔다(리뷰 R-364 — 로컬 최장 3.1초가 기본 5초에 가까웠다).
export default defineConfig({
  resolve: { alias },
  test: {
    environment: 'node',
    projects: [
      {
        resolve: { alias },
        test: { name: 'unit', environment: 'node', include: ['{app,core,modules,tests}/**/*.test.{ts,tsx}'], exclude: [...exclude, 'tests/arch/**'] },
      },
      {
        resolve: { alias },
        test: { name: 'arch', environment: 'node', include: ['tests/arch/**/*.test.{ts,tsx}'], exclude, testTimeout: 15_000 },
      },
    ],
  },
})
