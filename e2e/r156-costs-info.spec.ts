import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-156 — 비용 · 계약 월별 탭 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/CostsInfo.png`).
 * - 최고 관리자 — 다른 테스트가 쓰지 않는 해에 이 테스트가 만든 계약 넷(연 결제 둘 · 월 결제 · 일회성)과 결제 기록으로
 *   위 세 카드(관리용 월간 비용의 주기별 막대 · 일회성 몫 비율), 달별 막대(기록 없음 · ₩0 · 글자 값), 계약별 기간 막대를 본다. 밝은 · 어두운 × 1280 · 390px.
 * - 값이 적을 때 — 기록이 없는 기간(2000년)은 세 카드가 ₩0 이고 그래프 없이 안내 줄만.
 * - 권한 그룹 없는 사용자 — 비용 · 계약 메뉴 자체가 `cost` 조회 권한이라 404(월별 · 비교 탭 같음).
 * 출처 IP 는 문서용 예약 대역 198.51.100.200 ~ 249(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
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

/**
 * 공용 테스트 DB 의 다른 계약이 섞이지 않게 **아무 테스트도 쓰지 않는 해**(1970 ~ 1998 중 하나, 실행마다 다름)에 계약 넷을 만든다(리뷰 207 ②).
 * 연 결제 둘과 일회성 계약은 다음 해 7 ~ 9월까지 이어진다. 1999 를 고르면 2000년에 비용이 남아 "값이 적을 때"(2000년 ₩0)가 실패하므로 1999 는 제외한다(리뷰 R-324).
 * 1 · 2월은 값이 없어 "기록 없음", 3 ~ 5월은 월 결제, 6 · 7월은 기록이 있는 0원 달 "₩0", 8월부터 연 결제 둘 · 일회성.
 * 금액은 시안 규모(수십만 ~ 수백만 원), 결제 기록(실제 지출)도 함께 둔다. 연 · 월 결제는 끝나는 날로 해지해 갱신 목록에 남기지 않는다.
 */
async function seed(page: Page, tag: string, y: number) {
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 비용 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const base = { vendor: '예시 벤더', currency: 'KRW', autoRenew: false, softwareIds: [sw.id], renewDate: null }
  const make = (name: string, cycle: string, amount: string, startDate: string, endDate: string) =>
    post<{ id: string }>(page, '/api/cost/contracts', { ...base, name: `${name} ${tag}`, cycle, amount, startDate, endDate })
  const monthly = await make('예시 월 계약', 'MONTHLY', '350000', `${y}-03-01`, `${y}-05-31`)
  const annual = await make('예시 연 계약', 'ANNUAL', '6000000', `${y}-08-01`, `${y + 1}-07-31`)
  const annual2 = await make('예시 연 계약 둘', 'ANNUAL', '2400000', `${y}-10-01`, `${y + 1}-09-30`)
  const onetime = await make('예시 일회성', 'ONETIME', '1200000', `${y}-09-01`, `${y + 1}-08-31`)
  const pay = (contractId: string, paidAt: string, amountKrw: string) => post(page, '/api/cost/payments', {
    contractId, paidAt, amountForeign: null, currency: null, fxRate: null, fxSource: null, amountKrw, note: null, period: paidAt.slice(0, 7),
  })
  for (const m of ['03', '04', '05']) await pay(monthly.id, `${y}-${m}-25`, '350000')
  await pay(annual.id, `${y}-08-05`, '6000000')
  await pay(onetime.id, `${y}-09-05`, '1200000')
  await pay(annual2.id, `${y}-10-05`, '2400000')
  // 끝난 지 오래된 계약이 공용 테스트 DB 의 "갱신이 다가온 계약" 에 영영 남지 않게, 끝나는 날로 해지해 둔다(월간 비용은 그대로)
  for (const [c, end] of [[monthly, `${y}-05-31`], [annual, `${y + 1}-07-31`], [annual2, `${y + 1}-09-30`]] as const) {
    const now = (await (await page.request.get(`/api/cost/contracts/${c.id}`)).json()) as { version: number }
    await post(page, `/api/cost/contracts/${c.id}/state`, { version: now.version, action: 'TERMINATE', on: end })
  }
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

test('비용 월별 — 위 세 카드 · 달별 막대(기록 없음 · ₩0) · 계약별 기간 막대, 밝은 · 어두운 × 1280 · 390px (R-156)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const y = 1970 + randomInt(29) // 1970 ~ 1998 — 계약이 다음 해까지 이어지므로 1999 제외(리뷰 R-324)
  const ids = await seed(page, tag, y)
  const url = `/ko/costs?from=${y}-01&to=${y}-12`

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(url)
  // 이 해에는 이 테스트의 계약만 있으므로 합계를 단언한다.
  // 실제 지출 = 35만 × 3 + 600만 + 120만 + 240만 = 1,065만
  await expect(card(page, '실제 지출').locator('.info-card__big')).toHaveText('₩10,650,000')
  // 관리용 = 월 35만 × 3 + 연 50만 × 5(8 ~ 12월) + 연 둘 20만 × 3(10 ~ 12월) + 일회성 10만 × 4(9 ~ 12월) = 455만
  const accrued = card(page, '관리용 월간 비용')
  await expect(accrued.locator('.info-card__big')).toHaveText('₩4,550,000')
  await expect(accrued.getByRole('img')).toHaveAttribute('aria-label', '관리용 월간 비용 구성 — 연 결제 2 ₩3,100,000, 월 결제 1 ₩1,050,000, 일회성 1 ₩400,000')
  await expect(accrued.locator('.sw-legend li')).toHaveText(['연 결제 2 ₩3,100,000', '월 결제 1 ₩1,050,000', '일회성 1 ₩400,000'])
  const onetime = card(page, '일회성 비용')
  await expect(onetime.locator('.info-card__big')).toHaveText('₩400,000')
  await expect(onetime.getByRole('img')).toHaveAttribute('aria-label', '일회성 비용 — 관리용 월간 비용의 9%')

  // 달별 — 1 · 2월은 기록 시작 전 "기록 없음", 6 · 7월은 기록이 있는 0원 달 "₩0"(리뷰 207 ①), 나머지는 막대와 숨은 글
  const months = page.locator('.bars li')
  await expect(months).toHaveCount(12)
  for (const i of [0, 1]) {
    await expect(months.nth(i).locator('.bars__none')).toHaveText('기록 없음')
    await expect(months.nth(i).locator('.bars__bar')).toHaveCount(0)
  }
  for (const i of [5, 6]) {
    await expect(months.nth(i).locator('.bars__none')).toHaveText('₩0')
    await expect(months.nth(i).locator('.bars__bar')).toHaveCount(0)
  }
  await expect(months.nth(2).locator('.sr-only')).toHaveText('실제 지출 ₩350,000 · 관리용 월간 비용 ₩350,000')
  await expect(months.nth(7).locator('.sr-only')).toHaveText('실제 지출 ₩6,000,000 · 관리용 월간 비용 ₩500,000')
  // 관리용 월간 비용 막대는 테두리, 실제 지출은 채움(design-system v3.8)
  const outline = await page.locator('.bars__bar--accrued').first().evaluate((el) => getComputedStyle(el).backgroundColor)
  expect(outline).toBe('rgba(0, 0, 0, 0)')

  // 계약별 기간 막대 — 이 테스트의 넷만, 연 계약 줄: 거래처 · 주기, 막대 안 기간 글, 기간 합계와 비중
  const rows = page.getByRole('list', { name: '계약별' }).locator(':scope > li')
  await expect(rows).toHaveCount(4)
  const row = rows.filter({ has: page.locator(`a[href$="/contracts/${ids.annual}"]`) })
  // 해지한 계약이라 보조 줄 끝에 상태 글자 "해지" 가 붙는다(03-decisions 13-414, 리뷰 R-369)
  await expect(row.locator('.cost-gantt__name p')).toHaveText('예시 벤더 · 연 결제해지')
  await expect(row.locator('.cost-gantt__state')).toHaveText('해지')
  await expect(row.locator('.cost-gantt__bar')).toHaveText(`${y}/08/01 ~ ${y + 1}/07/31`)
  await expect(row.locator('.cost-gantt__sum b')).toHaveText('₩2,500,000')
  await expect(row.locator('.cost-gantt__share')).toHaveText('55%')
  await expect(rows.filter({ hasText: `예시 일회성 ${tag}` }).locator('.tag--onetime')).toHaveText('일회성')
  await shot(page, 'r156-costs-light-1280')

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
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
    for (const name of ['실제 지출', '관리용 월간 비용', '일회성 비용']) await expect(card(page, name).locator('.info-card__big'), name).toHaveText('₩0')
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
