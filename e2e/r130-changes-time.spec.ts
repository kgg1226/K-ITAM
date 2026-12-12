import { expect, test } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-130 — 변경 이력 첫 칸(시각)은 "yyyy/mm/dd HH:mm" 이 한 줄에 다 보이는 글자 폭 고정 칸이다.
 * 390px 에서는 표가 `.changes__scroll` 래퍼 안에서만 민다(문서 폭 = 화면 폭).
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r130/).
 */
test('변경 이력 — 1280px 에서 시각 칸이 잘리지 않고, 390px 에서는 래퍼 안에서 민다(R-130)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/changes')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const cell = page.locator('.changes__table tbody tr td:first-child').first()
  await expect(cell).toBeVisible()
  await expect(cell).toHaveText(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
  const { client, scroll } = await cell.evaluate((e) => ({ client: e.clientWidth, scroll: e.scrollWidth }))
  expect(scroll).toBeLessThanOrEqual(client)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r130-changes-light-1280.png` })

  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/settings/changes')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await expect(page.locator('.changes__table')).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  const narrow = await page.locator('.changes__table tbody tr td:first-child').first().evaluate((e) => ({ client: e.clientWidth, scroll: e.scrollWidth }))
  expect(narrow.scroll).toBeLessThanOrEqual(narrow.client)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r130-changes-light-390.png`, fullPage: true })
  expect(errors).toEqual([])
})
