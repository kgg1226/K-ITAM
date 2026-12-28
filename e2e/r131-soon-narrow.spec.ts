import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-131 — 대시보드 "곧 만료" 카드가 390px 에서 남은 날("n일 남음")을 한 줄로 두고, 네 칸 중 대상 칸을 가장 넓게 남긴다.
 * 문구 · 칸 구성은 그대로다(13-193 ③). 공용 테스트 DB 가 비어 있어도 줄이 생기도록 20일 뒤 끝나는 계약 하나를 먼저 만든다(이름은 지어낸 값).
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r131/).
 */
async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

test('대시보드 곧 만료 — 390px 에서 남은 날은 한 줄, 대상 칸이 가장 넓다(R-131)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag()
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `E2E 곧 만료 대상 ${tag}`, vendor: null, type: 'SAAS', note: null })
  await post(page, '/api/cost/contracts', {
    name: `E2E 곧 만료 연간 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: kstDay({ days: 20 - 365 }), endDate: kstDay({ days: 20 }), renewDate: null, autoRenew: false, softwareIds: [sw.id],
  })

  await page.setViewportSize({ width: 390, height: 844 })
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('/ko')
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const table = page.locator('.soon-card__table').first()
    await expect(table).toBeVisible()
    expect(await overflowsX(page), theme).toBe(false)
    const m = await table.evaluate((t) => {
      const row = t.querySelector('tbody tr')!
      const cells = [...row.children] as HTMLElement[]
      const days = row.querySelector('.soon-card__days') as HTMLElement
      const line = parseFloat(getComputedStyle(days).lineHeight)
      // 칸 높이는 줄 높이(대상 칸의 갱신 링크가 접히면 두 줄)를 따르므로 글 자체의 높이를 잰다
      const range = document.createRange()
      range.selectNodeContents(days)
      return { widths: cells.map((c) => c.getBoundingClientRect().width), daysText: range.getBoundingClientRect().height, line, daysTxt: days.innerText }
    })
    expect(m.daysTxt, theme).toMatch(/^\d+일 (남음|지남)$/)
    // 남은 날 칸의 글 높이는 한 줄 높이 이하
    expect(m.daysText, `${theme} ${JSON.stringify(m)}`).toBeLessThanOrEqual(m.line + 0.5)
    // 대상 칸(둘째)이 네 칸 중 가장 넓다
    expect(Math.max(...m.widths), `${theme} ${JSON.stringify(m.widths)}`).toBe(m.widths[1])
    if (process.env.SHOT_DIR) {
      await page.locator('.soon-card').first().scrollIntoViewIfNeeded()
      await page.locator('.soon-card').first().screenshot({ path: `${process.env.SHOT_DIR}/r131-soon-${theme}-390.png` })
    }
  }
  expect(errors).toEqual([])
})
