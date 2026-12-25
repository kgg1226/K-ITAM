import { expect, test } from '@playwright/test'
import { SEAT_PLAN, ensureSeatFixture } from './helpers'

/**
 * 좌석과 관리자는 **별개 축**이다(03-flows 10). 좌석을 끄면 집계가 줄고
 * 관리자를 켜도 집계는 그대로여야 한다.
 *
 * 2026-11-28(U-12d, 03-decisions ⑩ S-6) — 계정 목록은 조회 전용이 됐다. 좌석 · 관리자는 **소프트웨어 상세의 같은 표**에서 바꾼다.
 *
 * 바꾼 것은 끝에서 되돌린다 — 되돌리지 않으면 두 번째 실행에서 고를 행이 없어
 * 테스트가 조용히 건너뛰거나 깨진다.
 */
test('시트 토글은 집계를 바꾸고 관리자 토글은 바꾸지 않는다 — 소프트웨어 상세의 계정 표', async ({ page }) => {
  const detail = await ensureSeatFixture(page)

  // 계정 목록에는 고치는 칸이 없다(S-6)
  await page.goto('/ko/accounts?view=all')
  await expect(page.locator('table.accounts')).toBeVisible()
  await expect(page.locator('table.accounts input[aria-label="시트"]')).toHaveCount(0)
  await expect(page.locator('table.accounts input[aria-label="관리자"]')).toHaveCount(0)
  await expect(page.locator('table.accounts select')).toHaveCount(0)

  // 좌석 집계는 계정 탭(처음 탭)의 플랜 요약 표, 계정 표는 그 아래 목록 하나다(03-decisions 13-54 · 13-64)
  const seatOf = async () => {
    await page.goto(detail)
    const plan = page.locator('.plan-summary tbody tr').filter({ hasText: SEAT_PLAN })
    return ((await plan.locator('.seat-use__used').textContent()) ?? '').trim()
  }
  /** 계정 표 — 목록 하나다. 상한 있는 플랜(SEAT_PLAN)의 줄은 "플랜" 열로 가린다 */
  const group = () => page.locator('table.accounts tbody')

  const before = await seatOf()
  await page.goto(detail)
  /**
   * 좌석을 쓰는 행을 고르고 **사람으로 기억한다.** `:checked` 로 매번 다시 찾으면 좌석을 끈 뒤에는
   * 그 행이 걸리지 않아 되돌리기가 조용히 다른 행에 걸린다. 한 플랜에 같은 사람의 계정은 하나다.
   */
  // 시트 칸은 꼬리표 "시트 사용 / 시트 미사용"(13-193 ⑤) — 바꾸기는 줄의 ⋯ 안
  const first = group().locator('tr').filter({ hasText: SEAT_PLAN }).filter({ has: page.locator('.tag--seat') }).first()
  await expect(first, '시트를 쓰는 행이 없다').toBeVisible()
  // 사용자 칸에는 이메일 · 꼬리표도 붙으므로 이름만 읽는다(13-36)
  const who = ((await first.locator('.accounts__name').textContent()) ?? '').trim()
  expect(who).not.toBe('')
  const row = () => group().locator('tr').filter({ hasText: who }).first()

  // 체크 칸이 없다 — 고칠 수 있는 칸처럼 보이지 않는다(13-193 ⑤)
  await expect(group().locator('input[aria-label="시트"]')).toHaveCount(0)
  await expect(row().locator('.tag--seat')).toHaveText('시트 사용')
  const toggleSeat = async (to: string) => {
    await row().getByRole('button', { name: /계정 더 보기$/ }).click()
    await group().locator('tr.accounts__more-row').getByRole('button', { name: to }).click()
    await page.waitForTimeout(1200)
  }
  await toggleSeat('시트 미사용으로')
  const afterOff = await seatOf()
  expect(afterOff, '시트를 끄면 집계가 줄어야 한다').not.toBe(before)

  // 관리자는 좌석과 무관하다. 관리자 표시는 행 끝 ⋯ 로 여는 칸에 있다(13-36) — 사용자 옆 "관리자" 꼬리표로 지금 값을 본다
  await page.goto(detail)
  const toggleAdmin = async () => {
    await row().getByRole('button', { name: /계정 더 보기$/ }).click()
    await group().locator('tr.accounts__more-row').getByRole('button', { name: /^관리자/ }).click()
    await page.waitForTimeout(1200)
  }
  const wasAdmin = (await row().locator('.accounts__who .tag', { hasText: '관리자' }).count()) > 0
  await toggleAdmin()
  expect(await seatOf(), '관리자 토글은 시트를 변경하지 않는다').toBe(afterOff)

  // 원래대로 되돌린다.
  await page.goto(detail)
  await expect(row().locator('.accounts__who .tag', { hasText: '관리자' })).toHaveCount(wasAdmin ? 0 : 1)
  await toggleAdmin()
  await page.goto(detail)
  await expect(row().locator('.tag--quiet', { hasText: '시트 미사용' })).toHaveCount(1)
  await toggleSeat('시트 사용으로')
  expect(await seatOf(), '되돌리면 처음 숫자로 돌아와야 한다').toBe(before)
})
