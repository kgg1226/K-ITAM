import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-134 — 데이터 표 본문은 14px(03-decisions 13-231, design-system v3.7 "타이포"). 비용·계약 비교 탭 "이번 달 비용의 산출 근거" 표(월별 비율 표, 리뷰 R-337 에서 대시보드에서 옮김)의
 * 본문 칸이 14px, 머리글은 12px 이다. 공용 테스트 DB 에 이번 달 비용이 없어도 줄이 생기도록 이번 달에 걸친 연간 계약 하나를 먼저 만든다(지어낸 이름).
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r134/).
 */
async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

test('산출 근거 표 — 본문 14px · 머리글 12px, 390px 에서 가로 넘침 없음(R-134)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag()
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `E2E 표 글자 ${tag}`, vendor: null, type: 'SAAS', note: null })
  await post(page, '/api/cost/contracts', {
    name: `E2E 표 글자 연간 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: kstDay({ days: -100 }), endDate: kstDay({ days: 265 }), renewDate: null, autoRenew: false, softwareIds: [sw.id],
  })
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 900 })
    // 리뷰 R-337 — 표는 비교 탭의 접힌 "이번 달 비용의 산출 근거" 안에 있다(13-393 ①)
    await page.goto('/ko/costs?tab=compare')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
    await page.locator('details.month-basis summary').click()
    const table = page.locator('.month-share__table').first()
    await expect(table).toBeVisible()
    const size = await table.evaluate((t) => ({
      head: getComputedStyle(t.querySelector('thead th')!).fontSize,
      rowHead: getComputedStyle(t.querySelector('tbody th')!).fontSize,
      cells: [...t.querySelectorAll('tbody tr:first-child td')].map((c) => getComputedStyle(c).fontSize),
      tnum: getComputedStyle(t.querySelector('tbody td.num')!).fontVariantNumeric,
    }))
    expect(size.head).toBe('12px')
    expect(size.rowHead).toBe('14px')
    expect(size.cells.every((s) => s === '14px'), JSON.stringify(size.cells)).toBe(true)
    expect(size.tnum).toContain('tabular-nums')
    if (width === 390) expect(await overflowsX(page)).toBe(false)
    if (process.env.SHOT_DIR) {
      await page.locator('.month-share').first().scrollIntoViewIfNeeded()
      await page.locator('.month-share').first().screenshot({ path: `${process.env.SHOT_DIR}/r134-month-share-light-${width}.png` })
    }
  }
  expect(errors).toEqual([])
})

test('곧 만료 카드 표 — 본문 14px(디자인 판단 2026-12-10, R-134)', async ({ page }) => {
  const tag = uniqueTag()
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `E2E 곧 만료 글자 ${tag}`, vendor: null, type: 'SAAS', note: null })
  await post(page, '/api/cost/contracts', {
    name: `E2E 곧 만료 글자 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: kstDay({ days: 20 - 365 }), endDate: kstDay({ days: 20 }), renewDate: null, autoRenew: false, softwareIds: [sw.id],
  })
  await page.goto('/ko')
  const table = page.locator('.soon-card__table').first()
  await expect(table).toBeVisible()
  const size = await table.evaluate((t) => ({
    head: getComputedStyle(t.querySelector('thead th')!).fontSize,
    cells: [...t.querySelectorAll('tbody tr:first-child td')].slice(1).map((c) => getComputedStyle(c).fontSize),
  }))
  expect(size.head).toBe('12px')
  expect(size.cells.every((s) => s === '14px'), JSON.stringify(size.cells)).toBe(true)
})
