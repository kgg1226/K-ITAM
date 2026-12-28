import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-204 — 기록 묶음의 탭 줄(변경 이력 · 로그인 이력 · 개인정보 접속기록 · 접속 위치 · 내보내기 · 정기 점검)은 390px 에서도 한 줄이다.
 * 넘치면 탭 줄만 가로로 밀리고(페이지는 가로로 밀리지 않음), 지금 탭이 화면 밖이면 보이는 위치에서 시작한다.
 * 1280px 은 밀리지 않는 지금 모습 그대로다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function check(page: Page, path: string, current: string) {
  await page.goto(path)
  const nav = page.locator('nav.tabs').first()
  const links = nav.locator('a')
  await expect(nav.locator('a.tabs__on')).toHaveText(current)
  // 한 줄 — 모든 탭의 위쪽이 같다
  const tops = await links.evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().top)))
  expect(tops.length).toBeGreaterThanOrEqual(2)
  expect(new Set(tops).size, `탭 위치 ${tops.join(',')}`).toBe(1)
  // 지금 탭 전체가 탭 줄 안에 보인다
  await expect.poll(async () => {
    const [b, c] = await Promise.all([nav.boundingBox(), nav.locator('a.tabs__on').boundingBox()])
    return c!.x >= b!.x - 0.5 && c!.x + c!.width <= b!.x + b!.width + 0.5
  }).toBe(true)
  // 지금 탭 밑줄은 잘리지 않고 보인다(2px, 강조색)
  const under = await nav.locator('a.tabs__on').evaluate((a) => getComputedStyle(a).borderBottomWidth)
  expect(under).toBe('2px')
  expect(await overflowsX(page)).toBe(false)
}

test('기록 탭 줄 — 390px 에서 한 줄 · 지금 탭이 보이는 위치에서 시작, 1280px 그대로 (R-204)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.emulateMedia({ colorScheme: theme })
      for (const [path, name, label] of [
        ['/ko/settings/checks', '정기 점검', 'checks'],
        ['/ko/settings/changes', '변경 이력', 'changes'],
      ] as const) {
        await check(page, path, name)
        if (theme === 'dark') {
          await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        }
        if (process.env.SHOT_DIR && width === 390) {
          // 탭 줄과 그 아래 화면 머리까지(390px 은 사이드바가 위로 접혀 탭 줄이 아래에 있다)
          const nav = page.locator('nav.tabs').first()
          await nav.scrollIntoViewIfNeeded()
          const b = (await nav.boundingBox())!
          await page.screenshot({ path: `${process.env.SHOT_DIR}/r204-${label}-${theme}-390.png`, clip: { x: 0, y: Math.max(0, b.y - 24), width: 390, height: 200 } })
        }
      }
    }
  }
  expect(errors).toEqual([])
})
