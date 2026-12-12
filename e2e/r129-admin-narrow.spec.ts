import { expect, test } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-129 — 최고 관리자 설정 네 탭이 390px 에서 가로로 넘치지 않는다(design-system "390px 에서 가로 스크롤 없음").
 * 사용자별 권한의 항목별 권한 표는 `.table-scroll` 래퍼 안에서만 민다 — 칸(`.admin__grid` 의 오른쪽)은 화면 폭을 넘지 않는다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r129/).
 */
const TABS = ['/ko/admin/users', '/ko/admin/groups', '/ko/admin/visibility', '/ko/admin/log']

test('최고 관리자 설정 — 네 탭 모두 390px 에서 문서 폭 = 화면 폭, 표는 래퍼 안에서 민다(R-129)', async ({ page }) => {
  const errors = watchErrors(page)
  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 390, height: 844 })
    for (const url of TABS) {
      await page.goto(url)
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      await expect(page.locator('h1')).toHaveText('최고 관리자 설정')
      expect(await overflowsX(page), `${theme} ${url}`).toBe(false)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${theme} ${url}`).toBeLessThanOrEqual(390)
    }
    // 사용자별 권한 — 항목별 권한 표는 래퍼 안에서 가로로 민다
    await page.goto('/ko/admin/users')
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const wrap = page.locator('.admin__grid .table-scroll').first()
    await expect(wrap).toBeVisible()
    const { client, scroll } = await wrap.evaluate((e) => ({ client: e.clientWidth, scroll: e.scrollWidth }))
    expect(client).toBeLessThanOrEqual(390)
    expect(scroll).toBeGreaterThanOrEqual(client)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r129-admin-users-${theme}-390.png`, fullPage: true })
  }
  // 1280px 는 두 칸 그대로
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/admin/users')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const cols = await page.locator('.admin__grid').first().evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length)
  expect(cols).toBe(2)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r129-admin-users-light-1280.png`, fullPage: true })
  expect(errors).toEqual([])
})
