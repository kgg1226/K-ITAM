import { expect, test } from '@playwright/test'

/**
 * 리뷰 R-423 · 03-decisions 13-455 — 화면의 날짜 입력 칸은 가져오기와 같은 해석 함수를 쓴다(flows/integrity 14 "날짜 형식").
 * 구글 시트 · 엑셀의 한국어 표기를 붙여 넣으면 화면 표기(`2026/12/01`)로 바뀌고 틀림 표시가 없다. 연도가 없는 값은 그대로 틀림이다.
 */
test('날짜 입력 칸에 한국어 표기를 붙여 넣으면 2026/12/01 로 표시한다 (R-423)', async ({ page }) => {
  await page.goto('/ko/assets/new')
  const field = page.locator('#warranty')
  for (const v of ['2026. 12. 1', '2026. 12. 01.', '2026년 12월 1일', '20261201']) {
    await field.fill(v)
    await field.blur()
    await expect(field, v).toHaveValue('2026/12/01')
    expect(await field.evaluate((e: HTMLInputElement) => e.validationMessage), v).toBe('')
  }
  await field.fill('12월 1일')
  await field.blur()
  expect(await field.evaluate((e: HTMLInputElement) => e.validationMessage)).not.toBe('')
})
