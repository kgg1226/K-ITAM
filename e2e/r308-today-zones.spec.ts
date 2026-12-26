import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-308 — 대시보드 "오늘 할 일" 을 조치 필요 · 확인 필요 구역 둘로(03-decisions 13-376, 기준 그림 `docs/design/mockup/today-tasks-1226/zones.png`).
 * 카드 하나 안에 구역 이름(조치 필요 → 확인 필요 차례), 0건도 보이는 넷(판정 대기 · 초기화 필요 · 30일 안에 만료 · 실사 미확인)은 조치 필요 구역,
 * 분실 처리 항목은 "분실 조치"(구역 이름 "조치 필요" 와 겹치지 않는다), 구역 안에서 기한 지남(주황 숫자)이 앞, 한 구역 6개 넘으면 "+n" 버튼.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r308/).
 */

async function shot(page: Page, name: string) {
  if (!process.env.SHOT_DIR) return
  await page.locator('.today').screenshot({ path: `${process.env.SHOT_DIR}/${name}.png` })
}

for (const [width, theme] of [[1280, 'light'], [1280, 'dark'], [390, 'light'], [390, 'dark']] as const) {
  test(`오늘 할 일 구역 둘 — ${width}px ${theme} (R-308)`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko')
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const card = page.locator('.today')
    await expect(card).toBeVisible()

    // 구역 이름 — 조치 필요가 위, 확인 필요가 아래. 항목 이름에 "조치 필요" 는 없다
    const names = await card.locator('.today__name').allInnerTexts()
    expect(names[0]).toBe('조치 필요')
    if (names.length > 1) expect(names[1]).toBe('확인 필요')
    const action = card.locator('.today__zone[data-zone="action"]')
    for (const label of ['판정 대기', '초기화 필요', '30일 안에 만료', '실사 미확인']) {
      await expect(action.locator('.today-card__label', { hasText: label })).toHaveCount(1)
    }
    await expect(card.locator('.today-card__label', { hasText: /^조치 필요$/ })).toHaveCount(0)

    // 구역 안 순서 — 주황 숫자(기한 지남)가 그렇지 않은 항목보다 앞
    for (const zone of await card.locator('.today__zone').all()) {
      const warn = await zone.locator('.today-card__num').evaluateAll((els) => els.map((e) => e.classList.contains('is-warn') && e.textContent !== '0'))
      const firstPlain = warn.indexOf(false)
      if (firstPlain >= 0) expect(warn.slice(firstPlain)).not.toContain(true)
    }

    // 한 구역 6개까지 — 넘으면 일곱째 자리 "+n" 버튼, 누르면 펼쳐진다
    for (const zone of await card.locator('.today__zone').all()) {
      const more = zone.locator('button.today__more')
      const shown = await zone.locator('.today__cells > :not(button)').count()
      if (await more.count()) {
        expect(shown).toBe(6)
        await expect(more).toHaveAttribute('aria-expanded', 'false')
        const n = Number((await more.locator('.today__more-num').innerText()).replace('+', ''))
        await more.click()
        await expect(more).toHaveAttribute('aria-expanded', 'true')
        await expect(zone.locator('.today__cells > :not(button)')).toHaveCount(6 + n)
        await more.click()
      } else {
        expect(shown).toBeLessThanOrEqual(6)
      }
    }

    expect(await overflowsX(page)).toBe(false)
    await shot(page, `today-${width}-${theme}`)
    expect(errors).toEqual([])
  })
}
