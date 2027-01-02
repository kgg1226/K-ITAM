import { randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-369 — 비용·계약 › 월별 비용 "계약별" 막대의 색은 갱신일까지 남은 날이다(03-decisions 13-414, screens/cost "계약별 막대").
 * 다른 테스트가 쓰지 않는 해(1930 ~ 1959)에 시작하고 **계약 개월 수가 1** 인 계약을 만든다 — 월간 비용이 그 해의 한 달에만 잡혀
 * 화면에 이 테스트의 계약만 나오고, 종료일은 오늘을 기준으로 정할 수 있다. 만든 계약은 끝에서 지운다(갱신 목록 · 이번 달 비용에 남기지 않는다).
 * 이름은 지어낸 값. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 이름 · 종료일(오늘 + n일) · 기대하는 상태와 글자 */
const CASES = [
  { name: '91일', days: 91, state: 'live', note: null },
  { name: '90일', days: 90, state: 'soon', note: '갱신 90일 전' },
  { name: '31일', days: 31, state: 'soon', note: '갱신 31일 전' },
  { name: '30일', days: 30, state: 'urgent', note: '갱신 30일 전' },
  { name: '당일', days: 0, state: 'urgent', note: '오늘 갱신' },
  { name: '종료', days: -5, state: 'ended', note: '종료' },
  { name: '자동', days: -5, state: 'urgent', note: '갱신 5일 지남', autoRenew: true },
  { name: '일회', days: 10, state: 'live', note: null, cycle: 'ONETIME' },
  { name: '갱신함', days: -5, state: 'live', note: null, renewed: true },
  { name: '해지', days: 200, state: 'ended', note: '해지', terminated: true },
] as const

test('계약별 막대 — 90일 안 주황 · 30일 안 빨강 · 종료와 해지 회색 · 범례와 상태 글자, 1280 · 390px (R-369)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const y = 1930 + randomInt(30)
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 막대 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const base = { vendor: '예시 벤더', currency: 'KRW', renewDate: null, softwareIds: [sw.id] }
  const made: string[] = []
  const make = async (o: { name: string; startDate: string; endDate: string; months?: number; autoRenew?: boolean; cycle?: string; previousId?: string }) => {
    const c = await post<{ id: string }>(page, '/api/cost/contracts', { ...base, cycle: 'ANNUAL', autoRenew: false, amount: '100000', ...o })
    made.push(c.id)
    return c.id
  }
  try {
    for (const c of CASES) {
      const id = await make({
        name: `예시 ${c.name} ${tag}`, startDate: `${y}-03-01`, endDate: kstDay({ days: c.days }), months: 1,
        autoRenew: 'autoRenew' in c, cycle: 'cycle' in c ? c.cycle : 'ANNUAL',
      })
      // 뒤 계약 — 보이는 기간(그 해 3월)에 비용이 없게 오늘 다음 날부터 하루
      if ('renewed' in c) await make({ name: `예시 뒤 ${tag}`, startDate: kstDay({ days: 1 }), endDate: kstDay({ days: 1 }), previousId: id })
      if ('terminated' in c) {
        const now = (await (await page.request.get(`/api/cost/contracts/${id}`)).json()) as { version: number }
        await post(page, `/api/cost/contracts/${id}/state`, { version: now.version, action: 'TERMINATE', on: kstDay() })
      }
    }

    await page.setViewportSize({ width: 1280, height: 1000 })
    await page.goto(`/ko/costs?from=${y}-03&to=${y}-04`)
    const rows = page.getByRole('list', { name: '계약별' }).locator(':scope > li')
    await expect(rows).toHaveCount(CASES.length)
    for (const c of CASES) {
      const row = rows.filter({ has: page.getByRole('link', { name: `예시 ${c.name} ${tag}`, exact: true }) })
      await expect(row.locator('.cost-gantt__bar'), c.name).toHaveClass(`cost-gantt__bar cost-gantt--${c.state}`)
      if (c.note) await expect(row.locator('.cost-gantt__state'), c.name).toHaveText(c.note)
      else await expect(row.locator('.cost-gantt__state'), c.name).toHaveCount(0)
    }
    // 갱신할 계약의 목록은 [계약] 탭 한 곳에만 있다(03-decisions 13-465 · 리뷰 R-431)
    await expect(page.getByRole('heading', { name: '90일 안 갱신 계약' })).toHaveCount(0)
    // 종료일이 지난 자동 갱신 계약만 이유를 title 로 둔다
    await expect(page.locator('.cost-gantt__bar[title]')).toHaveCount(1)
    await expect(rows.filter({ hasText: `예시 자동 ${tag}` }).locator('.cost-gantt__bar')).toHaveAttribute('title', '자동 갱신 · 다음 기간 미등록')

    // 범례 — 네 항목, 견본의 색은 같은 상태의 막대와 같고 서로 다르다. 비중 막대는 한 색
    const legend = page.getByRole('list', { name: '막대 색' }).locator('li')
    await expect(legend).toHaveText(['30일 안 갱신', '90일 안 갱신', '진행 중', '종료 · 해지'])
    const look = (sel: string) => page.locator(sel).first().evaluate((e) => { const s = getComputedStyle(e); return `${s.borderTopColor} ${s.backgroundColor}` })
    const seen = new Set<string>()
    for (const state of ['urgent', 'soon', 'live', 'ended']) {
      const key = await look(`.cost-gantt__key.cost-gantt--${state}`)
      expect(key, state).toBe(await look(`.cost-gantt__bar.cost-gantt--${state}`))
      seen.add(key)
    }
    expect(seen.size).toBe(4)
    const shares = await page.locator('.cost-gantt__share-bar').evaluateAll((l) => l.map((e) => getComputedStyle(e).backgroundColor))
    expect(new Set(shares).size).toBe(1)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r369-1280.png`, fullPage: true })

    await page.setViewportSize({ width: 390, height: 1000 })
    await page.goto(`/ko/costs?from=${y}-03&to=${y}-04`)
    await expect(legend).toHaveCount(4)
    expect(await overflowsX(page)).toBe(false)
    expect(errors).toEqual([])
  } finally {
    // 뒤 계약부터 — 앞 계약을 먼저 지우면 사슬이 남는다
    for (const id of made.reverse()) expect((await page.request.delete(`/api/cost/contracts/${id}`)).status(), '만든 계약 지우기').toBe(204)
    expect((await page.request.delete(`/api/account/software/${sw.id}`)).status(), '만든 소프트웨어 지우기').toBe(204)
  }
})
