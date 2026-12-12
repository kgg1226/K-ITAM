import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-156 — 비용 · 계약 월별 탭 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/CostsInfo.png`).
 * - 최고 관리자 — 이 시험이 만든 계약 셋(연 결제 · 월 결제 · 일회성, 공용 시험 DB 의 다른 계약보다 큰 금액이라 계약별 앞 15줄에 든다)으로
 *   위 세 카드(관리용 월간 비용의 주기별 막대 · 일회성 몫 비율), 달별 막대의 글자 값, 계약별 기간 막대를 본다. 밝은 · 어두운 × 1280 · 390px.
 * - 값이 적을 때 — 기록이 없는 기간(2000년)은 세 카드가 ₩0 이고 그래프 없이 안내 줄만.
 * - 권한 그룹 없는 사용자 — 비용 · 계약 메뉴 자체가 `cost` 조회 권한이라 404(월별 · 비교 탭 같음).
 * 공용 시험 DB 의 다른 계약도 함께 보이므로 합계 숫자는 단언하지 않고, 이 시험의 계약 줄 · 막대 글을 본다.
 * 출처 IP 는 문서용 예약 대역 198.51.100.200 ~ 249(다른 시험과 겹치지 않음). 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function seed(page: Page, tag: string) {
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 비용 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const base = { vendor: '예시 벤더', currency: 'KRW', autoRenew: false, softwareIds: [sw.id] }
  const annual = await post<{ id: string }>(page, '/api/cost/contracts', {
    ...base, name: `예시 연 계약 ${tag}`, cycle: 'ANNUAL', amount: '9000000000',
    startDate: kstDay({ months: -3 }), endDate: kstDay({ months: 9, days: -1 }), renewDate: kstDay({ months: 9, days: -1 }),
  })
  await post(page, '/api/cost/contracts', {
    ...base, name: `예시 월 계약 ${tag}`, cycle: 'MONTHLY', amount: '400000000',
    startDate: kstDay({ months: -8 }), endDate: kstDay({ months: 16 }), renewDate: null,
  })
  await post(page, '/api/cost/contracts', {
    ...base, name: `예시 일회성 ${tag}`, cycle: 'ONETIME', amount: '3000000000',
    startDate: kstDay({ months: -1 }), endDate: kstDay({ months: 23 }), renewDate: null,
  })
  return { annual: annual.id }
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r156-user-${tag}@example.com`
  const { id } = await post<{ id: string }>(page, '/api/directory/people', { email, name: `E2E 비용 열람 ${tag}`, orgId: null, jobRoleId: null })
  const { tempPassword } = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: id })
  expect(tempPassword).toBeTruthy()
  const ip = `198.51.100.${200 + randomInt(50)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' }, data: { email, password: tempPassword },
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

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const showDay = (d: string) => d.replaceAll('-', '/')

test('비용 월별 — 위 세 카드 · 달별 막대 · 계약별 기간 막대, 밝은 · 어두운 × 1280 · 390px (R-156)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const ids = await seed(page, tag)

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/costs')
  await expect(card(page, '실제 지출').locator('.info-card__big')).toHaveText(/^-?₩[\d,]+$/)
  // 관리용 월간 비용 — 주기별 범주 막대(연 결제 · 월 결제 · 일회성), 막대 글과 범례가 같은 값
  const accrued = card(page, '관리용 월간 비용')
  await expect(accrued.locator('.info-card__big')).toHaveText(/^₩[1-9][\d,]*$/)
  const bar = accrued.getByRole('img')
  await expect(bar).toHaveAttribute('aria-label', /^관리용 월간 비용 구성 — 연 결제 \d+ ₩[\d,]+, .*월 결제 \d+ ₩[\d,]+.*일회성 \d+ ₩[\d,]+/)
  await expect(accrued.locator('.sw-legend li').first()).toContainText('연 결제')
  // 일회성 몫 — 관리용 월간 비용 가운데 비율
  const onetime = card(page, '일회성 몫')
  await expect(onetime.getByRole('img')).toHaveAttribute('aria-label', /^일회성 몫 — 관리용 월간 비용의 \d+%$/)
  await expect(onetime).toContainText(/관리용 월간 비용의 \d+%/)

  // 달별 — 고른 기간(12달)을 그대로 펼치고, 막대마다 같은 값을 글자로
  const months = page.locator('.bars li')
  await expect(months).toHaveCount(12)
  await expect(months.first().locator('.sr-only')).toHaveText(/^실제 지출 -?₩[\d,]+ · 관리용 월간 비용 ₩[\d,]+$/)
  // 관리용 월간 비용 막대는 테두리, 실제 지출은 채움(design-system v3.8)
  const outline = await page.locator('.bars__bar--accrued').first().evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(outline).toBe('rgba(0, 0, 0, 0)')

  // 계약별 기간 막대 — 이 시험의 연 계약 줄: 거래처 · 주기, 막대 안 기간 글, 기간 합계와 비중
  const rows = page.getByRole('list', { name: '계약별' }).locator('li')
  const row = rows.filter({ has: page.locator(`a[href$="/contracts/${ids.annual}"]`) })
  await expect(row).toHaveCount(1)
  await expect(row.locator('.cost-gantt__name p')).toHaveText('예시 벤더 · 연 결제')
  await expect(row.locator('.cost-gantt__bar')).toHaveText(`${showDay(kstDay({ months: -3 }))} ~ ${showDay(kstDay({ months: 9, days: -1 }))}`)
  await expect(row.locator('.cost-gantt__sum b')).toHaveText(/^₩[1-9][\d,]*$/)
  await expect(row.locator('.cost-gantt__share')).toHaveText(/^\d+%$/)
  await expect(rows.filter({ hasText: `예시 일회성 ${tag}` }).locator('.tag--onetime')).toHaveText('일회성')
  await shot(page, 'r156-costs-light-1280')

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('/ko/costs')
      if (theme === 'dark') {
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (!(theme === 'light' && width === 1280)) await shot(page, `r156-costs-${theme}-${width}`)
    }
  }
  expect(errors).toEqual([])
})

test('값이 적을 때 — 기록이 없는 기간은 세 카드 ₩0, 그래프 없이 안내 줄(R-156)', async ({ page }) => {
  const errors = watchErrors(page)
  for (const [theme, width] of [['light', 1280], ['light', 390], ['dark', 1280], ['dark', 390]] as const) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto('/ko/costs?from=2000-01&to=2000-12')
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    for (const name of ['실제 지출', '관리용 월간 비용', '일회성 몫']) await expect(card(page, name).locator('.info-card__big'), name).toHaveText('₩0')
    await expect(page.locator('.cost-figs [role=img]')).toHaveCount(0)
    await expect(page.locator('.costs__block--card .empty')).toHaveText(['이 기간에 잡힌 비용이 없습니다.', '이 기간에 잡힌 비용이 없습니다.'])
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r156-costs-sparse-${theme}-${width}`)
  }
  expect(errors).toEqual([])
})

test('권한 그룹 없는 사용자 — 비용 · 계약 메뉴는 cost 조회 권한이라 월별 · 비교 탭 모두 404(R-156)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const { ctx, user } = await plainUser(browser, page, uniqueTag(5))
  try {
    expect((await user.goto('/ko/costs'))?.status()).toBe(404)
    expect((await user.goto('/ko/costs?tab=compare'))?.status()).toBe(404)
  } finally {
    await ctx.close()
  }
})
