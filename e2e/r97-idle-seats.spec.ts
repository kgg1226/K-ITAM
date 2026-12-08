import { expect, test, type Page } from '@playwright/test'
import { kstDay, shownDay, uniqueTag } from './helpers'

/**
 * 소프트웨어 상세 플랜 요약 표의 빈 좌석 줄(01-structure R-97 · 03-decisions 13-182 · 13-184, screens "플랜 요약 표").
 * 월 결제 플랜은 "빈 좌석 n · 축소 가능 · 매월 ₩x", 연 결제 플랜은 "빈 좌석 n · 다음 갱신 시 축소 권고(YYYY/MM/DD) · 연 ₩x".
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 사람 이름 · 메일은 지어낸 값이다.
 */

async function post<T>(page: Page, url: string, data: unknown): Promise<T | null> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return text ? (JSON.parse(text) as T) : null
}

test('빈 시트 줄 — 월 결제는 축소 가능 · 매월, 연 결제는 다음 갱신 시 축소 권고 · 연', async ({ page }) => {
  const tag = uniqueTag(7)
  const sw = (await post<{ id: string }>(page, '/api/account/software', { name: `E2E 빈 시트 ${tag}`, vendor: null, type: 'SAAS', note: null }))!
  // 월 결제 플랜 — 상한 5 · 2명 · 월 ₩12,000 → 빈 3석 · 매월 ₩36,000
  const monthly = (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name: '월 결제', seatTotal: 5, unitPrice: '12000', unitPriceMonths: 1, currency: 'KRW', order: 1,
  }))!
  // 연 결제 플랜 — 상한 4 · 3명 · 월 ₩20,000 → 빈 1석 · 연 ₩240,000
  const annual = (await post<{ id: string }>(page, '/api/account/plans', {
    softwareId: sw.id, name: '연 결제', seatTotal: 4, unitPrice: '20000', unitPriceMonths: 1, currency: 'KRW', order: 2,
  }))!
  for (const [plan, count] of [[monthly.id, 2], [annual.id, 3]] as const) {
    for (let i = 0; i < count; i++) {
      const who = (await post<{ id: string }>(page, '/api/directory/people', {
        email: `e2e-idle-${tag}-${plan.slice(0, 4)}-${i}@example.com`, name: `빈시트 ${tag}-${plan.slice(0, 4)}-${i}`, orgId: null, jobRoleId: null,
      }))!
      await post(page, '/api/account/accounts', {
        softwareId: sw.id, planId: plan, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null,
        loginId: `idle-${tag}-${plan.slice(0, 4)}-${i}`,
      })
    }
  }
  const renew = kstDay({ days: 45 })
  await post(page, '/api/cost/contracts', {
    name: `E2E 연간 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '2400000', currency: 'KRW',
    startDate: kstDay({ days: -30 }), endDate: kstDay({ months: 11 }), renewDate: renew, autoRenew: false,
    softwareIds: [sw.id], planBySoftware: { [sw.id]: annual.id },
  })

  await page.goto(`/ko/software/${sw.id}`)
  const summary = page.locator('.plan-summary')
  const row = (name: string) => summary.locator('tbody tr').filter({ has: page.getByRole('link', { name, exact: true }) })
  await expect(row('월 결제').locator('.plan-summary__idle')).toHaveText('빈 시트 3 · 축소 가능 · 매월 ₩36,000')
  await expect(row('월 결제').locator('.plan-summary__idle')).toHaveClass(/plan-summary__idle--monthly/)
  await expect(row('연 결제').locator('.plan-summary__idle')).toHaveText(`빈 시트 1 · 다음 갱신 시 축소 권고(${shownDay(renew)}) · 연 ₩240,000`)
  await expect(row('연 결제').locator('.plan-summary__idle')).toHaveClass(/plan-summary__idle--annual/)
  if (process.env.SHOT_DIR) await summary.screenshot({ path: `${process.env.SHOT_DIR}/r97-plan-summary.png` })
})
