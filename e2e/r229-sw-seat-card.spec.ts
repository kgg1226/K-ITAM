import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-229 — 소프트웨어 현황 "시트 사용" 카드 막대를 시트 게이지로(03-decisions 13-251 ①, design-system "좌석 사용률 막대",
 * QA 2026-12-20 #2). 따로 만든 막대(`sw-seatbar`)는 사용 0 시트에도 채움 2px 이 보였고 사용률 구간 색이 없었다.
 * - 카드 그림은 대시보드 카드와 같은 `SeatGauge`(8px) — 채움 폭 = 사용 / 보유, 색 구간은 u0 ~ u4.
 * - 사용 0 시트면 채움 폭 0(빈 테스트 DB 에서만 — 공용 DB 는 다른 테스트의 시트가 쌓인다).
 * 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r229/).
 */

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** core/domain/seat.ts seatClass 와 같은 눈금 — 화면이 같은 구간을 쓰는지 본다 */
function band(used: number, total: number): string {
  if (total === 0) return used > 0 ? 'u4' : 'u0'
  const r = (used / total) * 100
  if (r > 100) return 'u4'
  if (r >= 95) return 'u3'
  if (r >= 80) return 'u2'
  if (r >= 60) return 'u1'
  return 'u0'
}

async function card(page: Page) {
  const c = page.locator('.sw-card-seats')
  await expect(c).toBeVisible()
  const big = (await c.locator('.info-card__big').innerText()).replace(/\s+/g, ' ')
  const m = big.match(/^(\d[\d,]*) \/ (\d[\d,]*)/)
  expect(m, big).not.toBeNull()
  const used = Number(m![1].replace(/,/g, ''))
  const total = Number(m![2].replace(/,/g, ''))
  return { c, used, total }
}

async function fill(page: Page) {
  const gauge = page.locator('.sw-card-seats .seat__bar')
  return gauge.evaluate((el) => {
    const f = el.firstElementChild as HTMLElement
    return { cls: f.className, width: f.getBoundingClientRect().width, outer: el.getBoundingClientRect().width, height: el.getBoundingClientRect().height }
  })
}

async function shot(page: Page, name: string, el?: string) {
  if (!process.env.SHOT_DIR) return
  const path = `${process.env.SHOT_DIR}/${name}.png`
  if (el) await page.locator(el).screenshot({ path })
  else await page.screenshot({ path, fullPage: false })
}

for (const width of [1280, 390]) {
  test(`소프트웨어 현황 — 시트 사용 카드는 시트 게이지(폭 · 구간 색이 숫자와 같음) — ${width}px (R-229)`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/software')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
    await expect(page.locator('.sw-seatbar')).toHaveCount(0)
    const { used, total } = await card(page)
    test.skip(total === 0, '보유 시트가 없으면 카드에 그림이 없다')
    const f = await fill(page)
    expect(f.height).toBe(8)
    expect(f.cls).toBe(band(used, total))
    expect(f.width).toBeCloseTo(f.outer * Math.min(1, used / total), 0)
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r229-software-dark-${width}`)
    expect(errors).toEqual([])
  })
}

test('사용 0 시트면 채움 폭 0, 80% 면 u2 (R-229, 빈 DB)', async ({ page }) => {
  test.skip(!process.env.E2E_EMPTY_DB, '빈 테스트 DB(E2E_EMPTY_DB=1)에서만')
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const sw = await post(page, '/api/account/software', { name: `예시 문서 도구 R229 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const plan = await post(page, '/api/account/plans', { softwareId: sw.id, name: '팀', seatTotal: 5, unitPrice: null, currency: null, order: 1 })
  await page.setViewportSize({ width: 1280, height: 900 })

  await page.goto('/ko/software')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  let { used, total } = await card(page)
  expect([used, total]).toEqual([0, 5])
  let f = await fill(page)
  expect(f.width).toBe(0)
  expect(f.cls).toBe('u0')
  await shot(page, 'r229-card-zero-light', '.sw-card-seats')

  for (let n = 1; n <= 4; n++) {
    const p = await post(page, '/api/directory/people', { email: `e2e-r229-${tag}-${n}@example.com`, name: `예시 이용자 ${tag}-${n}`, orgId: null, jobRoleId: null })
    await post(page, '/api/account/accounts', { softwareId: sw.id, planId: plan.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r229-${tag}-${n}` })
  }
  await page.reload()
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  ;({ used, total } = await card(page))
  expect([used, total]).toEqual([4, 5])
  f = await fill(page)
  expect(f.cls).toBe('u2')
  expect(f.width).toBeCloseTo(f.outer * 0.8, 0)
  await shot(page, 'r229-card-80-light', '.sw-card-seats')
  expect(errors).toEqual([])
})
