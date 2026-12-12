import { expect, test, type Page } from '@playwright/test'
import { overflowsX, softwareNamed, watchErrors } from './helpers'

/**
 * 리뷰 R-120 — 글자 크기 여섯 단계(12 · 13 · 14 · 16 · 22 · 28px) · 금액은 본문 글꼴(03-decisions 13-218, design-system "타이포" v3.5).
 *
 * 글자가 커져도 390px 에서 가로 스크롤이 생기지 않는지 여섯 화면 × 밝은 · 어두운 테마로 본다. 캡처는 `SHOT_DIR` 이 있을 때만,
 * 이름 앞에 `SHOT_PREFIX`(고치기 전 "before", 고친 뒤 "after")를 붙인다 — 같은 화면을 나란히 놓으려는 것이다.
 * 크기 자체는 `tests/arch/design.test.ts` 가드가 본다. 빈 DB 를 전제하지 않는다 — 자산은 목록의 첫 줄, 소프트웨어는 이름으로 다시 쓴다.
 */

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${process.env.SHOT_PREFIX ?? 'after'}-${name}.png`, fullPage: true })
}

async function firstAsset(page: Page): Promise<string | null> {
  const rows = (await (await page.request.get('/api/lifecycle/assets')).json()) as { id: string }[]
  return rows[0]?.id ?? null
}

test('여섯 화면 × 밝은 · 어두운 × 1280 · 390px — 390px 에서 가로 스크롤 없음(R-120)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const sw = await softwareNamed(page, 'E2E 글자 크기 고정')
  const asset = await firstAsset(page)
  const screens: [string, string][] = [
    ['dashboard', '/ko'],
    ['asset-list', '/ko/assets'],
    ...(asset ? [['asset-detail', `/ko/assets/${asset}`] as [string, string]] : []),
    ['software-detail', `/ko/software/${sw.id}`],
    ['costs', '/ko/costs'],
    ['settings', '/ko/settings'],
  ]
  expect(asset, '자산이 하나는 있어야 자산 상세를 본다').not.toBeNull()
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      for (const [name, url] of screens) {
        await page.goto(url)
        await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
        await expect(page.locator('main')).toBeVisible()
        if (width === 390) expect(await overflowsX(page), `${name} ${theme} 390px 가로 넘침`).toBe(false)
        await shot(page, `${name}-${theme}-${width}`)
      }
    }
  }
  expect(errors).toEqual([])
})
