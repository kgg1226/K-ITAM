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
    // 파일마다 남긴 변경 기록의 칸이 이름 표에 있는지 대조한다(13-413 ③ · 리뷰 R-367)
    setupFiles: ['tests/setup/change-log-words.ts'],
    // 시간 제한(리뷰 R-286, docs/rulebook/05-test.md). 기본 5초로는 CI 러너가 느린 때 평소 0.5초인 테스트가 끊기고,
    // 끊긴 테스트가 아직 쓰는 동안 다음 정리가 외래 키 오류로 이어 실패했다(2026-12-21 · 2026-12-22, 문서만 바꾼 PR).
    // CI 통과 8회 실측의 가장 느린 테스트 2.52초의 약 6배 — 3배(7.6초)에 러너 지연 여유를 더했다. 준비 · 정리는 cleanDb 가 표 66개를 지우므로 더 길게.
    testTimeout: 15_000,
    hookTimeout: 30_000,
  },
  resolve: {
    alias: { '@': resolve(import.meta.dirname, '.') },
  },
})
