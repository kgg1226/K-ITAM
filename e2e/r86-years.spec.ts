import { expect, test, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-86 — 연도별 비용(03-decisions 13-174 ⑤ · ⑥, screens 계약 "갱신 · 연도별 비용").
 *
 * - 가: 사슬이 한 계약뿐이면 "이어진 계약이 없습니다." — "갱신 단추로 …" 는 그 계약에 갱신 단추가 보일 때만 잇는다(해지한 계약은 없음).
 * - 나: 금액에 주기 꼬리("/월" · "/년"), 전년 대비는 주기가 같은 바로 위 줄과만 — 월간 뒤의 연간은 "—".
 *
 * 이 시험이 만든 계약은 끝에 지운다(결제가 없어 지워진다 — 뒤 계약부터). 이름은 지어낸 것이다(03-decisions 13-150).
 */
async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  return (await res.json()) as T
}

async function drop(page: Page, ...ids: string[]) {
  for (const id of ids) expect((await page.request.delete(`/api/cost/contracts/${id}`)).status()).toBeLessThan(300)
}

test('가 — 한 계약뿐인 연도별 비용: 갱신 단추가 있으면 두 문장, 해지한 계약은 한 문장', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = String(Date.now()).slice(-6)
  const sw = await post(page, '/api/account/software', { name: `예시 메모 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const c = await post(page, '/api/cost/contracts', {
    name: `E2E 연도별 빈 칸 ${tag}`, vendor: '예시 벤더', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, softwareIds: [sw.id],
  })

  const years = page.getByRole('region', { name: '연도별 비용' })
  await page.goto(`/ko/contracts/${c.id}`)
  await expect(page.locator('.contract__tools').getByRole('link', { name: '갱신' })).toBeVisible()
  await expect(years.locator('.empty')).toHaveText('이어진 계약이 없습니다. 갱신 단추로 다음 계약을 만들면 연도별로 쌓입니다.')

  // 해지하면 갱신 단추가 없다 — 누를 단추가 없는 자리의 "단추로 …" 도 없다
  const row = (await (await page.request.get(`/api/cost/contracts/${c.id}`)).json()) as { version: number }
  await post(page, `/api/cost/contracts/${c.id}/state`, { version: row.version, action: 'TERMINATE', on: '2026-06-30' })
  await page.goto(`/ko/contracts/${c.id}`)
  await expect(page.locator('.contract__tools').getByRole('link', { name: '갱신' })).toHaveCount(0)
  await expect(years.locator('.empty')).toHaveText('이어진 계약이 없습니다.')

  await drop(page, c.id)
  expect(errors).toEqual([])
})

test('나 — 월간 → 월간 → 연간: 금액에 "/월" · "/년", 주기가 바뀐 줄의 전년 대비는 "—"', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = String(Date.now()).slice(-6)
  const sw = await post(page, '/api/account/software', { name: `예시 회의 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const base = { vendor: '예시 벤더', currency: 'KRW', renewDate: null, autoRenew: false, softwareIds: [sw.id] }
  const m1 = await post(page, '/api/cost/contracts', {
    ...base, name: `E2E 회의 월간 ${tag}`, cycle: 'MONTHLY', amount: '150000', startDate: '2025-01-01', endDate: '2025-12-31',
  })
  const m2 = await post(page, '/api/cost/contracts', {
    ...base, name: `E2E 회의 월간 ${tag}`, cycle: 'MONTHLY', amount: '165000', startDate: '2026-01-01', endDate: '2026-12-31', previousId: m1.id,
  })
  const a3 = await post(page, '/api/cost/contracts', {
    ...base, name: `E2E 회의 연간 ${tag}`, cycle: 'ANNUAL', amount: '1800000', startDate: '2027-01-01', endDate: '2027-12-31', previousId: m2.id,
  })

  await page.goto(`/ko/contracts/${a3.id}`)
  const lines = page.getByRole('region', { name: '연도별 비용' }).locator('tbody tr')
  await expect(lines).toHaveCount(3)
  await expect(lines.nth(0).locator('td').nth(1)).toHaveText('₩150,000/월')
  await expect(lines.nth(0).locator('td').nth(2)).toHaveText('—')
  await expect(lines.nth(1).locator('td').nth(1)).toHaveText('₩165,000/월')
  await expect(lines.nth(1).locator('td').nth(2)).toHaveText('+10%')
  await expect(lines.nth(2).locator('td').nth(1)).toHaveText('₩1,800,000/년')
  await expect(lines.nth(2).locator('td').nth(2)).toHaveText('—')

  await drop(page, a3.id, m2.id, m1.id)
  expect(errors).toEqual([])
})
