import { defineConfig } from '@playwright/test'

// 계정 값은 `.env` 에서만 읽는다. 코드에 기본값을 두면 그 값이 저장소에 남는다.
process.loadEnvFile('.env')

/** 빈 DB 가 있어야 하는 테스트 */
const EMPTY_DB = /r133-class-empty\.spec\.ts|r342-start-order\.spec\.ts|r344-no-class-empty\.spec\.ts/

/**
 * 화면 왕복 검사. **손으로 눌러 본 것은 저장소에 남지 않는다** —
 * 4-D 에서 "브라우저로 34건 돌렸다" 가 치명 두 건을 놓쳤다(07-pitfalls 39).
 *
 * 서버는 미리 띄워 둔다(`npm run build && npm start`). 여기서 띄우면
 * 빌드 시간이 매번 더해져 돌리지 않게 된다.
 */
export default defineConfig({
  testDir: './e2e',
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  // `test.only` 가 남으면 CI 가 나머지를 돌리지 않고 통과한다 — CI 에서는 실패로 본다(03-decisions 13-379)
  forbidOnly: !!process.env.CI,
  reporter: [['list']],
  use: {
    baseURL: 'http://localhost:3000',
    // 변경 api 는 같은 출처만 받는다(07-permissions, 03-decisions 13-46). 브라우저가 아닌 api 호출(page.request)은 Origin 을 싣지 않으므로
    // 원장 주소를 싣는다 — 브라우저가 보내는 요청에는 같은 값이 실린다. 테스트 안에서 따로 만든 묶음(browser.newContext ·
    // playwright.request.newContext)도 물려받지만, extraHTTPHeaders 를 스스로 주면 이 값이 통째로 덮이므로 origin 을 함께 싣는다
    extraHTTPHeaders: { origin: 'http://localhost:3000' },
    locale: 'ko-KR',
    timezoneId: 'Asia/Seoul',
    launchOptions: {
      executablePath: process.env.CHROMIUM_PATH || undefined,
      // 로캘이 C 인 컨테이너에서는 Chrome 이 한글 파일 이름을 "download" 로 바꾼다 — 첨부·내보내기
      // 내려받기 이름을 볼 수 없다(07-pitfalls 58). 브라우저만 UTF-8 로캘로 띄운다.
      env: { ...process.env, LANG: 'C.UTF-8', LC_ALL: 'C.UTF-8' },
    },
  },
  projects: [
    { name: 'setup', testMatch: /auth\.setup\.ts/ },
    // 아무것도 없는 DB 에서만 보이는 화면 — 다른 테스트가 자료를 만들기 전에 돈다(리뷰 R-311)
    { name: 'empty', dependencies: ['setup'], testMatch: EMPTY_DB, use: { storageState: 'e2e/.auth/state.json' } },
    {
      name: 'screens',
      dependencies: ['setup', 'empty'],
      // 로그인은 setup 에서 한 번만. 테스트마다 다시 들어가면 뒤쪽이 막힌다.
      use: { storageState: 'e2e/.auth/state.json' },
      testIgnore: [/auth\.setup\.ts/, EMPTY_DB],
    },
  ],
})
