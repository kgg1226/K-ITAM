import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-94 — 퇴사 정리 상자 "해제할 계정" 의 월 비용(03-decisions 13-179, screens 임직원 상세).
 *
 * 월 ₩12,000 플랜 · 연 ₩360,000(월 ₩30,000) 플랜 · 무료(₩0) 플랜 · 플랜 없는 계정을 가진 사람을 만든다 → `?do=leave` 의 해제할 계정 네 줄,
 * 금액이 있는 두 줄만 "₩12,000/월" · "₩30,000/월", 묶음 끝 "해제하면 줄어드는 비용 매월 ₩42,000". 한 줄을 해제하면 줄과 합계가 함께 준다.
 * 리뷰 R-118 — 시트 상한 5 인 월 ₩20,000 플랜 계정을 더해 합계 둘째 줄 "해제해도 나가는 비용 매월 ₩20,000 — 다른 사람에게 할당할 시트"(13-216).
 * 합계 줄은 0 인 줄을 그리지 않는다.
 * 퇴사 처리는 최고 관리자만 한다(07-permissions) — 상자를 여는 사람은 늘 `cost.amount` 를 본다. 금액 칸이 없는 응답은 DB 테스트가 본다.
 *
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150).
 */

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

test('해제할 계정 줄마다 그 플랜의 월 비용, 무료 · 플랜 없음은 금액 없이, 묶음 끝 합계 두 줄 — 해제하면 함께 준다(R-94 · R-118)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(7)
  const person = await post<{ id: string }>(page, '/api/directory/people', {
    email: `e2e-r94-${tag}@example.com`, name: `E2E 비용 정리 ${tag}`, orgId: null, jobRoleId: null,
  })

  const names = {
    monthly: `E2E 월 단가 도구 ${tag}`, yearly: `E2E 연 단가 도구 ${tag}`, free: `E2E 무료 도구 ${tag}`, bare: `E2E 플랜 없는 도구 ${tag}`,
    capped: `E2E 시트 상한 도구 ${tag}`,
  }
  const sw: Record<keyof typeof names, string> = { monthly: '', yearly: '', free: '', bare: '', capped: '' }
  for (const k of Object.keys(names) as (keyof typeof names)[]) {
    sw[k] = (await post(page, '/api/account/software', { name: names[k], vendor: null, type: 'SAAS', note: null })).id
  }
  const plan = (softwareId: string, name: string, unitPrice: string, unitPriceMonths: number, seatTotal: number | null = null) =>
    post(page, '/api/account/plans', { softwareId, name, seatTotal, unitPrice, unitPriceMonths, currency: 'KRW' })
  const plans = {
    monthly: (await plan(sw.monthly, '월 플랜', '12000', 1)).id,
    yearly: (await plan(sw.yearly, '연 플랜', '360000', 12)).id,
    free: (await plan(sw.free, '무료 플랜', '0', 1)).id,
    // 시트 5 를 사 둔 플랜 — 이 사람 하나만 쓰므로 상한 안(해제해도 나가는 비용, 13-216)
    capped: (await plan(sw.capped, '상한 플랜', '20000', 1, 5)).id,
  }
  const account = (softwareId: string, planId: string | null) => post(page, '/api/account/accounts', {
    softwareId, planId, personId: person.id, isAdmin: false, consumesSeat: planId !== null, isShared: false, sharedAccountResponsibleId: null, loginId: null,
  })
  await account(sw.monthly, plans.monthly)
  await account(sw.yearly, plans.yearly)
  await account(sw.free, plans.free)
  await account(sw.bare, null)
  await account(sw.capped, plans.capped)

  await page.goto(`/ko/people/${person.id}?do=leave`)
  const box = page.getByRole('region', { name: '퇴사 정리' })
  const accounts = box.getByRole('region', { name: /^해제할 계정/ })
  await expect(accounts.locator('.offboard__count')).toHaveText('5')
  const row = (name: string) => accounts.getByRole('listitem').filter({ has: page.getByRole('link', { name, exact: true }) })
  await expect(row(names.monthly).locator('.offboard__cost')).toHaveText('₩12,000/월')
  await expect(row(names.yearly).locator('.offboard__cost')).toHaveText('₩30,000/월')
  await expect(row(names.free).locator('.offboard__cost')).toHaveCount(0)
  await expect(row(names.bare).locator('.offboard__cost')).toHaveCount(0)
  await expect(row(names.capped).locator('.offboard__cost')).toHaveText('₩20,000/월')
  // 합계 두 줄 — 읽는 순서대로 줄어드는 비용 → 나가는 비용(13-216)
  await expect(accounts.locator('.offboard__total')).toHaveText([
    '해제하면 줄어드는 비용 매월 ₩42,000',
    '해제해도 나가는 비용 매월 ₩20,000 — 다른 사람에게 할당할 시트',
  ])
  // 맡은 것 · 아래 한 줄은 그대로 account 의 조각이 그린다 — 해제할 계정 뒤
  await expect(box).toContainText("남은 계정 · 맡은 공용 계정은 퇴사 뒤 소프트웨어 계정 '확인 필요' 에")
  await page.screenshot({ path: 'test-results/r94-box.png', fullPage: true })

  // 한 줄을 해제하면 그 줄과 합계가 함께 준다
  await accounts.getByRole('button', { name: `${names.yearly} 해제` }).click()
  await expect(accounts.locator('.offboard__count')).toHaveText('4')
  await expect(row(names.yearly)).toHaveCount(0)
  await expect(accounts.locator('.offboard__total')).toHaveText([
    '해제하면 줄어드는 비용 매월 ₩12,000',
    '해제해도 나가는 비용 매월 ₩20,000 — 다른 사람에게 할당할 시트',
  ])

  // 줄어드는 비용이 0 이 되면 그 줄은 없고 나가는 비용 한 줄만 남는다
  await accounts.getByRole('button', { name: `${names.monthly} 해제` }).click()
  await expect(accounts.locator('.offboard__count')).toHaveText('3')
  await expect(accounts.locator('.offboard__total')).toHaveText(['해제해도 나가는 비용 매월 ₩20,000 — 다른 사람에게 할당할 시트'])

  // 금액이 붙은 마지막 줄을 해제하면 합계 줄이 없다("매월 ₩0" 을 보이지 않는다)
  await accounts.getByRole('button', { name: `${names.capped} 해제` }).click()
  await expect(accounts.locator('.offboard__count')).toHaveText('2')
  await expect(accounts.locator('.offboard__total')).toHaveCount(0)
  expect(errors).toEqual([])
})
