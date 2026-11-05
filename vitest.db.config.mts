import { resolve } from 'node:path'
import { defineConfig } from 'vitest/config'

// DB 가 필요한 테스트만 돌린다. 이름이 *.db.test.ts 인 것들이다.
// .env 를 읽어야 DATABASE_URL 이 들어온다 — 운영에서는 환경변수로 주입되므로 없으면 넘어간다.
try {
  process.loadEnvFile('.env')
} catch {
  // 이미 주입된 경우
}

export default defineConfig({
  test: {
    environment: 'node',
    // 모듈 테스트, 스키마 제약, 코어 앱 장치(알림·잠금).
    // 제약과 코어 장치는 모듈에 속하지 않으므로 tests/ 아래에 둔다.
    include: ['modules/**/*.db.test.ts', 'tests/**/*.db.test.ts'],
    // 같은 테이블을 건드리는 파일이 동시에 돌면 서로의 행을 지운다.
    fileParallelism: false,
  },
  resolve: {
    alias: { '@': resolve(import.meta.dirname, '.') },
  },
})
