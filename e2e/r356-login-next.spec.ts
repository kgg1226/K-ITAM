import { expect, test, type Browser } from '@playwright/test'
import { authText } from '@/core/locales/ko'
import { loginEither, STATE_FILE } from './helpers'

/**
 * 로그인 만료 뒤 원래 화면으로 복귀(03-decisions 13-403 · 리뷰 R-356).
 *
 * 세션 만료는 쿠키를 지워 재현한다 — proxy 는 세션 쿠키가 없는 화면 요청을 `/ko/login?next=<경로+조건>` 으로 보낸다.
 * 로그인 횟수 제한은 출처 IP 마다라 테스트마다 다른 IP(198.51.100.171 부터)를 쓴다.
 * 로그인은 한 사람 한 세션이라 공용 로그인 상태(state.json)를 끝낸다 — submitLogin 이 새 세션으로 다시 저장한다.
 */
const BASE = 'http://localhost:3000'

async function open(browser: Browser, ip: string) {
  const ctx = await browser.newContext({ baseURL: BASE, storageState: STATE_FILE, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  return { ctx, page: await ctx.newPage() }
}

test('필터가 있는 자산 목록 · 알림함을 만료된 상태에서 열고 로그인하면 같은 주소가 열린다', async ({ browser }) => {
  for (const [ip, path] of [
    ['198.51.100.171', '/ko/assets?status=IN_USE&q=%EB%85%B8%ED%8A%B8%EB%B6%81'],
    ['198.51.100.172', '/ko/notifications'],
  ] as const) {
    const { ctx, page } = await open(browser, ip)
    try {
      await ctx.clearCookies()
      await page.goto(path)
      await page.waitForURL((u) => u.pathname === '/ko/login')
      expect(new URL(page.url()).searchParams.get('next'), path).toBe(path)
      await loginEither(page)
      await page.waitForURL((u) => u.pathname + u.search === path)
    } finally {
      await ctx.close()
    }
  }
})

test('외부 주소를 next 로 전달하면 대시보드가 열린다', async ({ browser }) => {
  const { ctx, page } = await open(browser, '198.51.100.173')
  try {
    await ctx.clearCookies()
    await page.goto('/ko/login?next=' + encodeURIComponent('//evil.example.com/ko/assets'))
    await loginEither(page)
    await page.waitForURL((u) => u.origin === BASE && u.pathname === '/ko')
  } finally {
    await ctx.close()
  }
})

test('임직원 추가 입력 중 만료된 뒤 새 탭에서 로그인하고 다시 시도하면 1건이 등록된다', async ({ browser }) => {
  const { ctx, page } = await open(browser, '198.51.100.174')
  const email = `e2e-r356-${Date.now()}@example.com`
  try {
    await page.goto('/ko/people?new=1')
    await page.fill('#name', '만료 점검 대상')
    await page.fill('#email', email)
    await ctx.clearCookies()
    await page.click('.people__form button[type=submit]')
    await expect(page.locator('.people__error')).toHaveText(authText.signInRequired)
    // 입력값은 그대로 남는다
    await expect(page.locator('#name')).toHaveValue('만료 점검 대상')

    const tab = await ctx.newPage()
    await tab.goto('/ko/login')
    await loginEither(tab)
    await tab.close()

    await page.click('.people__form button[type=submit]')
    const count = async () =>
      ((await (await page.request.get('/api/directory/people')).json()) as { email?: string }[]).filter((p) => p.email === email).length
    await expect.poll(count).toBe(1)
  } finally {
    await ctx.close()
  }
})
