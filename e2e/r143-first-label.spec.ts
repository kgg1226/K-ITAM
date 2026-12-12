import { expect, test, type Page } from '@playwright/test'
import { kstDay, uniqueTag } from './helpers'

/**
 * 갱신 예정 금액 누계 선의 첫 점 이름(01-structure R-143, QA 순회 2026-12-12 #3). 끝 점 글처럼 첫 점 글도 그림 안쪽(왼쪽 끝을 점)에 붙여
 * 그림 밖으로 잘리지 않는다. 빈 DB 를 전제하지 않는다 — 이번 달에 갱신하는 연간 계약을 하나 만든다. 이름은 지어낸 값이다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

test.beforeAll(async ({ browser }) => {
  const page = await browser.newPage({ storageState: 'e2e/.auth/state.json', baseURL: 'http://localhost:3000' })
  const tag = uniqueTag(7)
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 첫 달 갱신 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  // 갱신일 = 오늘(한국 시간) — 누계 선의 첫 달(이번 달)에 점 이름이 생긴다
  await post(page, '/api/cost/contracts', {
    name: `E2E 첫 달 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: kstDay({ months: -12 }), endDate: kstDay({ days: 30 }), renewDate: kstDay(), autoRenew: false,
    softwareIds: [sw.id],
  })
  await page.close()
})

for (const width of [1280, 390]) {
  test(`${width}px — 첫 점 · 끝 점 이름이 그림 안에 있다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/finance/renewals')
    const svg = page.locator('svg.fin__svg').first()
    await expect(svg).toBeVisible()
    const labels = await svg.evaluate((el: SVGSVGElement) => {
      const w = el.viewBox.baseVal.width
      const dots = [...el.querySelectorAll('circle')].map((c) => Number(c.getAttribute('cx')))
      return [...el.querySelectorAll('text')].map((t) => {
        const bb = t.getBBox()
        return { x: Number(t.getAttribute('x')), from: bb.x, to: bb.x + bb.width, w, first: Math.min(...dots), last: Math.max(...dots) }
      })
    })
    const first = labels.find((l) => Math.abs(l.x - (l.first - 6)) < 0.5)
    const last = labels.find((l) => Math.abs(l.x - (l.last + 6)) < 0.5)
    expect(first, '첫 점 이름(왼쪽 끝을 점 −6 에)').toBeTruthy()
    expect(last, '끝 점 누계').toBeTruthy()
    for (const l of [first!, last!]) {
      expect(l.from).toBeGreaterThanOrEqual(0)
      expect(l.to).toBeLessThanOrEqual(l.w)
    }
    // 점 위 글끼리 겹치지 않는다 — 첫 점 글이 안쪽으로 붙어도 이웃 글과 같은 높이에 겹치지 않음
    const boxes = await svg.evaluate((el: SVGSVGElement) => [...el.querySelectorAll('text')].map((t) => {
      const bb = t.getBBox()
      return { x0: bb.x, x1: bb.x + bb.width, y0: bb.y, y1: bb.y + bb.height, t: t.textContent }
    }))
    for (const [i, a] of boxes.entries()) {
      for (const b of boxes.slice(i + 1)) {
        expect(a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1, `${a.t} / ${b.t}`).toBe(false)
      }
      expect(a.y0, `${a.t} 윗부분`).toBeGreaterThanOrEqual(0)
    }
    if (process.env.SHOT_DIR) {
      await page.locator('.fin__chart').first().evaluate((e) => { e.scrollLeft = 0 })
      await page.locator('.fin-page__card').filter({ has: svg }).screenshot({ path: `${process.env.SHOT_DIR}/r143-renewals-${width}.png` })
    }
  })
}
