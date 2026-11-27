import { expect, test } from '@playwright/test'
import { SEAT_SW, ensureSeatFixture } from './helpers'

/**
 * 좌석과 관리자는 **별개 축**이다(03-flows 10). 좌석을 끄면 집계가 줄고
 * 관리자를 켜도 집계는 그대로여야 한다.
 *
 * 바꾼 것은 끝에서 되돌린다 — 되돌리지 않으면 두 번째 실행에서 고를 행이 없어
 * 테스트가 조용히 건너뛰거나 깨진다.
 */
test('좌석 토글은 집계를 바꾸고 관리자 토글은 바꾸지 않는다', async ({ page }) => {
  await ensureSeatFixture(page)
  await page.goto('/ko/accounts?view=all')

  /**
   * 좌석을 쓰면서 플랜이 붙은 행을 고르고 **자리를 기억한다.**
   * `:checked` 필터로 매번 다시 찾으면 좌석을 끈 뒤에는 그 행이 걸리지 않아
   * 되돌리기가 조용히 다른 행에 걸린다.
   */
  // **자기 고정 데이터의 행만** 고른다. 다른 테스트가 상한 없는 플랜에 남긴 행을 고르면
  // 좌석을 꺼도 숫자(`n / 무제한` 의 이용자 수)가 그대로라 이 검사가 엉뚱하게 실패한다.
  const candidates = page
    .locator('.accounts tbody tr')
    .filter({ hasText: SEAT_SW })
    .filter({ has: page.locator('td input[aria-label="좌석"]:checked') })
    .filter({ hasNot: page.locator('td select[aria-label="플랜"] option:checked:text-is("플랜 없음")') })
  expect(await candidates.count(), '좌석을 쓰는 행이 없다').toBeGreaterThan(0)
  const key = (await candidates.first().locator('td').nth(1).textContent())?.trim() ?? ''
  const all = page.locator('.accounts tbody tr')
  let index = -1
  for (let i = 0; i < (await all.count()); i++) {
    const seat = all.nth(i).locator('td input[aria-label="좌석"]')
    const plan = all.nth(i).locator('td select[aria-label="플랜"] option:checked')
    if (
      (await seat.count()) > 0 && (await seat.isChecked()) &&
      ((await plan.textContent()) ?? '') !== '플랜 없음' &&
      ((await all.nth(i).locator('td').nth(2).textContent())?.trim() ?? '') === SEAT_SW &&
      ((await all.nth(i).locator('td').nth(1).textContent())?.trim() ?? '') === key
    ) {
      index = i
      break
    }
  }
  expect(index, '고를 행을 찾지 못했다').toBeGreaterThanOrEqual(0)
  const row = page.locator('.accounts tbody tr').nth(index)

  const software = (await row.locator('td').nth(2).textContent())?.trim() ?? ''
  // 그 행이 쓰는 플랜을 정확히 집는다. 첫 플랜을 보면 상한 없는 뷰어가 걸려
  // 좌석을 꺼도 숫자가 그대로다.
  const planLabel = (await row.locator('td select[aria-label="플랜"] option:checked').textContent()) ?? ''
  const planName = planLabel.split('·').pop()?.trim() ?? ''
  expect(planName && planName !== '플랜 없음', '상한 있는 플랜이 붙은 행이 없다').toBe(true)

  const seatOf = async () => {
    await page.goto('/ko/software')
    const card = page.locator('.software__card').filter({ hasText: software }).first()
    const seat = card.locator('.seat').filter({ hasText: planName }).first()
    return ((await seat.locator('.seat__count').textContent()) ?? '').trim()
  }

  const before = await seatOf()

  await page.goto('/ko/accounts?view=all')
  await row.locator('td input[aria-label="좌석"]').uncheck()
  await page.waitForTimeout(1200)
  const afterOff = await seatOf()
  expect(afterOff, '좌석을 끄면 집계가 줄어야 한다').not.toBe(before)

  // 관리자는 좌석과 무관하다.
  await page.goto('/ko/accounts?view=all')
  const adminBox = row.locator('td input[aria-label="관리자"]')
  const wasAdmin = await adminBox.isChecked()
  await adminBox.setChecked(!wasAdmin)
  await page.waitForTimeout(1200)
  expect(await seatOf(), '관리자 토글은 좌석을 바꾸지 않는다').toBe(afterOff)

  // 원래대로 되돌린다.
  await page.goto('/ko/accounts?view=all')
  await adminBox.setChecked(wasAdmin)
  await page.waitForTimeout(1000)
  await page.goto('/ko/accounts?view=all')
  await row.locator('td input[aria-label="좌석"]').check()
  await page.waitForTimeout(1200)
  expect(await seatOf(), '되돌리면 처음 숫자로 돌아와야 한다').toBe(before)
})
