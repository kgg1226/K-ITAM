import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-309 — 오늘 할 일에서 건수가 0인 항목도 표시(03-decisions 13-377, 결정 보드 2번 "0건도 보이게").
 * 0건 항목은 회색 "0"(`today-card--zero`, 의미색 · 주황 숫자 없음)이고 보조 줄이 비지 않는다(S-16).
 * 예시 데이터에서 0건인 "해외 접속" · "재확인 필요" 가 이제 보인다(R-308 까지는 0건이면 숨김).
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r309/).
 */

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.locator('.today').screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}

for (const [width, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'light'], [390, 'dark']] as const) {
  test(`오늘 할 일 0건 항목 표시 — ${width}px ${theme} (R-309)`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko')
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const card = page.locator('.today')
    await expect(card).toBeVisible()

    // 6개 넘는 구역은 펼친 뒤 본다(13-376 ⑥)
    for (const b of await card.locator('button.today__more').all()) await b.click()
    const zero = card.locator('.today-card--zero')
    expect(await zero.count()).toBeGreaterThan(0)
    for (const z of await zero.all()) {
      await expect(z.locator('.today-card__num')).toHaveText('0')
      await expect(z.locator('.today-card__num')).not.toHaveClass(/is-warn/)
      expect((await z.locator('.today-card__sub').innerText()).trim()).not.toBe('')
    }
    // R-308 까지 0건이면 숨던 항목도 보인다
    for (const label of ['해외 접속', '재확인 필요']) {
      const c = card.locator('.today-card', { has: page.locator('.today-card__label', { hasText: new RegExp(`^${label}`) }) })
      await expect(c).toHaveCount(1)
    }
    await page.mouse.move(0, 0)
    await shot(page, `today-zero-${width}-${theme}`)
    expect(await overflowsX(page)).toBe(false)
    expect(errors).toEqual([])
  })
}
