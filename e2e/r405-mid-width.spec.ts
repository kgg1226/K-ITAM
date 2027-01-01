import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-405(rulebook 04-ui "폰 너비", 그림 docs/design/mockup/mid-width-0102) — 390px 과 1280px 사이의 너비에서 정기 점검의 업무 이름이
 * 겹치거나 한두 자씩 꺾이지 않고, 감가상각 표의 마지막 열이 카드 안에 있거나 스크롤로 보인다. 글자가 겹치거나 `overflow: hidden` 안에서
 * 잘리면 화면의 가로 스크롤이 생기지 않으므로 `overflowsX` 로는 찾지 못한다 — 좌표로 본다. 지어낸 이름만 쓴다.
 */
const WIDTHS = [600, 700, 860, 900, 1000, 1024, 1100, 1280]

let classId = ''
test.beforeAll(async ({ browser }) => {
  // 억 단위 금액 — 감가상각 표가 가장 넓어지는 자료
  const page = await browser.newPage({ baseURL: 'http://localhost:3000', storageState: 'e2e/.auth/state.json' })
  const post = async <T,>(url: string, data: unknown): Promise<T> => {
    const res = await page.request.post(url, { headers: { origin: 'http://localhost:3000' }, data })
    expect(res.status(), url).toBe(201)
    return (await res.json()) as T
  }
  const tag = uniqueTag(5)
  const top = await post<{ id: string; version: number }>('/api/classification/classes', { parentId: null, name: `예시 장비 ${tag}`, code: await unusedClassCode(page, 'W') })
  // 내용연수가 있어야 감가액 · 잔존가 칸이 채워진다
  const life = await page.request.patch(`/api/classification/classes/${top.id}`, { headers: { origin: 'http://localhost:3000' }, data: { version: top.version, usefulLifeYears: 5 } })
  expect([200, 204]).toContain(life.status())
  classId = top.id
  const a = await post<{ id: string }>('/api/lifecycle/assets', {
    name: `예시 서버 ${tag}`, classId: top.id, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  const got = (await (await page.request.get(`/api/lifecycle/assets/${a.id}`)).json()) as { version: number }
  const res = await page.request.put(`/api/cost/assets/${a.id}/purchase`, {
    headers: { origin: 'http://localhost:3000' }, data: { version: got.version, purchasePrice: '1234567890', purchasedAt: '2024-01-15' },
  })
  expect([200, 204]).toContain(res.status())
  await page.close()
})

async function checksRows(page: Page, width: number) {
  await page.setViewportSize({ width, height: 900 })
  await page.goto('/ko/settings/checks')
  const tasks = page.locator('.checks__table > tbody > .checks__row .checks__task')
  // 수정 전에는 업무 열이 0px 까지 줄어 보이지 않는 것으로 판정된다 — 붙어 있는지만 기다린다
  await expect(tasks.first()).toBeAttached()
  const bad = await page.locator('.checks__table > tbody > .checks__row').evaluateAll((rows) => {
    /** 글자의 줄 수 — 글자 범위의 줄 상자 가운데 세로 위치가 다른 것의 개수 */
    const count = (el: Element) => {
      const range = document.createRange()
      range.selectNodeContents(el)
      const tops = new Set<number>()
      for (const r of Array.from(range.getClientRects())) if (r.width > 0) tops.add(Math.round(r.top))
      return tops.size
    }
    const out: string[] = []
    for (const row of rows) {
      const task = row.querySelector('.checks__task')
      const period = row.querySelector('.checks__period')
      if (!task || !(task as HTMLElement).offsetParent) continue
      const lines = count(task)
      if (lines > 2) out.push(`${task.textContent?.trim()} ${lines}줄`)
      const w = task.getBoundingClientRect().width
      if (getComputedStyle(row).display !== 'grid' && w < 160) out.push(`${task.textContent?.trim()} 업무 열 ${Math.round(w)}px`)
      if (period && getComputedStyle(row).display !== 'grid') {
        // 업무 이름 글자가 대상 기간 칸 안으로 들어가지 않는다
        const range = document.createRange(); range.selectNodeContents(task)
        const right = Math.max(...Array.from(range.getClientRects()).map((r) => r.right))
        if (right > period.getBoundingClientRect().left + 0.5) out.push(`${task.textContent?.trim()} 대상 기간과 겹침`)
      }
    }
    return out
  })
  return bad
}

for (const width of WIDTHS) {
  test(`${width}px — 정기 점검의 업무 이름이 두 줄 이하이고 옆 칸과 겹치지 않는다`, async ({ page }) => {
    const errors = watchErrors(page)
    expect(await checksRows(page, width)).toEqual([])
    expect(errors).toEqual([])
  })

  test(`${width}px — 감가상각 표의 마지막 열이 카드 안에 있거나 스크롤로 보인다`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto(`/ko/finance/hardware?category=${classId}`)
    const card = page.locator('.fin-page__table-wrap').first()
    await expect(card).toBeVisible()
    const r = await card.evaluate((el) => {
      const table = el.querySelector('table')!
      const cells = Array.from(table.querySelectorAll('tbody td.num')) as HTMLElement[]
      return {
        fits: table.getBoundingClientRect().right <= el.getBoundingClientRect().right + 0.5,
        scrolls: getComputedStyle(el).overflowX === 'auto' && el.scrollWidth > el.clientWidth,
        // 금액 칸의 글자가 칸 밖으로 나가지 않는다(옆 칸과 겹치지 않음)
        spill: cells.filter((c) => c.scrollWidth > c.clientWidth + 1).map((c) => c.textContent),
        region: el.getAttribute('role') === 'region' && el.tabIndex === 0 && !!el.getAttribute('aria-label'),
      }
    })
    expect(r.fits || r.scrolls, `${width}px 마지막 열`).toBe(true)
    expect(r.spill).toEqual([])
    expect(r.region).toBe(true)
    expect(errors).toEqual([])
  })
}
