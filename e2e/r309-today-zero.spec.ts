import { expect, test, type Page } from '@playwright/test'
import { openToday, overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-309 — 오늘 할 일에서 건수가 0인 항목도 표시(03-decisions 13-377). 0건 항목은 접혀 있고 펼쳐야 보인다(13-378 · 리뷰 R-310).
 * 0건 항목은 회색 "0"(`today-card--zero`, 의미색 · 주황 숫자 없음)이고 보조 줄이 비지 않는다(S-16).
 * 예시 데이터에서 0건인 "외부 인력 종료" · "재확인 필요" 가 이제 보인다(R-308 까지는 0건이면 숨김). 꺼진 기능("해외 접속")은 보이지 않는다.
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

    // 접힌 처음 모습에는 0건 항목이 없다 — 펼친 뒤 본다(13-378 ②)
    await expect(card.locator('.today-card--zero')).toHaveCount(0)
    await openToday(page)
    const zero = card.locator('.today-card--zero')
    expect(await zero.count()).toBeGreaterThan(0)
    for (const z of await zero.all()) {
      await expect(z.locator('.today-card__num')).toHaveText('0')
      await expect(z.locator('.today-card__num')).not.toHaveClass(/is-warn/)
      expect((await z.locator('.today-card__sub').innerText()).trim()).not.toBe('')
    }
    const cardOf = (label: string) => card.locator('.today-card', { has: page.locator('.today-card__label', { hasText: new RegExp(`^${label}`) }) })
    // R-308 까지 0건이면 숨던 항목도 보인다
    for (const label of ['외부 인력 종료', '재확인 필요']) await expect(cardOf(label)).toHaveCount(1)
    // 기능이 꺼진 항목은 0건 칸도 없다(13-377 ② · 리뷰 430) — 예시 데이터는 접속 위치 확인이 꺼져 있다
    await expect(cardOf('해외 접속')).toHaveCount(0)
    await page.mouse.move(0, 0)
    await shot(page, `today-zero-${width}-${theme}`)
    expect(await overflowsX(page)).toBe(false)
    expect(errors).toEqual([])
  })
}
