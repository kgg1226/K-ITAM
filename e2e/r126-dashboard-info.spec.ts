import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-126 — 대시보드 인포그래픽형(03-decisions 13-226, 기준 그림 `mockup/dashboard-info-1210/`).
 * - 시험 계정(최고 관리자) — 카드 다섯(하드웨어 자산 · 월간 비용 · 시트 사용 · 내년 예상 · 갱신 일정), 밝은 · 어두운 × 1280 · 390px 에서 가로 넘침 없음.
 * - 권한 그룹 없는 사용자 — 비용 카드가 없고 하드웨어 자산 카드가 줄 전체를 쓴다(디자인 회신 2026/12/10 "빈 칸을 남기지 않는다").
 * 사용자는 이 시험이 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 두고 찍지 않는다(r125 와 같은 길). 출처 IP 는 문서용 예약 대역
 * 198.51.100.150 ~ 199(다른 시험과 겹치지 않음). 이름은 지어낸 값이다.
 */
const BASE = 'http://localhost:3000'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r126-${tag}@example.com`
  const person = await page.request.post('/api/directory/people', { data: { email, name: `E2E 대시보드 ${tag}`, orgId: null, jobRoleId: null } })
  expect(person.status()).toBeLessThan(300)
  const { id } = (await person.json()) as { id: string }
  const grant = await page.request.post('/api/admin/accounts', { data: { personId: id } })
  const { tempPassword } = (await grant.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  const ip = `198.51.100.${150 + randomInt(50)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user }
}

const TITLES = ['하드웨어 자산', '월간 비용', '시트 사용', '내년 소프트웨어 예상 비용', '앞으로 12개월 갱신 일정']

test('인포그래픽 카드 — 최고 관리자는 다섯, 밝은 · 어두운 × 1280 · 390px 에서 넘침 없음(R-126)', async ({ page }) => {
  const errors = watchErrors(page)
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/ko')
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      await expect(page.locator('.dash__figures .info-card__title')).toHaveText(TITLES)
      expect(await overflowsX(page), `${theme} ${width}`).toBe(false)
      await shot(page, `r126-dashboard-${theme}-${width}`)
    }
  }
  expect(errors).toEqual([])
})

test('인포그래픽 카드 — 권한 그룹 없는 사용자는 하드웨어 자산 카드 하나가 줄 전체(R-126)', async ({ page, browser }) => {
  const { ctx, user } = await plainUser(browser, page, uniqueTag(6))
  try {
    for (const width of [1280, 390]) {
      await user.setViewportSize({ width, height: 900 })
      await user.goto('/ko')
      await expect(user.locator('.dash__figures .info-card__title')).toHaveText(['하드웨어 자산'])
      const card = (await user.locator('.info-card--hardware').boundingBox())!
      const grid = (await user.locator('.dash__figures').boundingBox())!
      expect(Math.abs(card.width - grid.width)).toBeLessThan(1)
      expect(await overflowsX(user)).toBe(false)
      await shot(user, `r126-dashboard-nocost-light-${width}`)
    }
  } finally {
    await ctx.close()
  }
})
