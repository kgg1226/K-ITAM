import { expect, test } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-129 — 사용자 계정(왼쪽 메뉴 계정)과 최고 관리자 설정 세 탭이 390px 에서 가로로 넘치지 않는다(design-system "390px 에서 가로 스크롤 없음").
 * 한 사람의 권한 화면(`?user=`)에서 항목별 권한 표는 `.table-scroll` 래퍼 안에서만 민다 — 칸(`.admin__grid` 의 오른쪽)은 화면 폭을 넘지 않는다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r129/).
 */
const PAGES = [
  ['/ko/admin/users', '사용자 계정'], ['/ko/admin/groups', '최고 관리자 설정'], ['/ko/admin/visibility', '최고 관리자 설정'], ['/ko/admin/log', '최고 관리자 설정'],
] as const

test('사용자 계정 · 최고 관리자 설정 — 네 화면 모두 390px 에서 문서 폭 = 화면 폭, 표는 래퍼 안에서 민다(R-129)', async ({ page }) => {
  const errors = watchErrors(page)
  for (const theme of ['light', 'dark'] as const) {
    await page.setViewportSize({ width: 390, height: 844 })
    for (const [url, title] of PAGES) {
      await page.goto(url)
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      await expect(page.locator('h1')).toHaveText(title)
      expect(await overflowsX(page), `${theme} ${url}`).toBe(false)
      expect(await page.evaluate(() => document.documentElement.scrollWidth), `${theme} ${url}`).toBeLessThanOrEqual(390)
    }
    // 한 사람의 권한 — 항목별 권한 표는 래퍼 안에서 가로로 민다
    await page.goto('/ko/admin/users')
    await page.locator('table.logins tbody a').first().click()
    await page.waitForURL(/\/admin\/users\?user=/)
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const wrap = page.locator('.admin__areas .table-scroll').first()
    await expect(wrap).toBeVisible()
    const { client, scroll } = await wrap.evaluate((e) => ({ client: e.clientWidth, scroll: e.scrollWidth }))
    expect(client).toBeLessThanOrEqual(390)
    expect(scroll).toBeGreaterThanOrEqual(client)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r129-admin-users-${theme}-390.png`, fullPage: true })
  }
  // 1280px 의 권한 그룹은 두 칸 그대로(목록 · 편집)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/admin/groups')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const cols = await page.locator('.admin__grid').first().evaluate((e) => getComputedStyle(e).gridTemplateColumns.split(' ').length)
  expect(cols).toBe(2)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r129-admin-groups-light-1280.png`, fullPage: true })
  expect(errors).toEqual([])
})
