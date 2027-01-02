import { expect, test, type Page } from '@playwright/test'
import { openToday, overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-308 — 대시보드 "오늘 할 일" 을 조치 필요 · 확인 필요 구역 둘로(03-decisions 13-376, 기준 그림 `docs/design/mockup/today-tasks-1226/zones.png`).
 * 카드 하나 안에 구역 이름(조치 필요 → 확인 필요 차례), 판정 대기 · 초기화 필요 · 계약 갱신 · 무상 수리 만료 · 실사 미확인은 조치 필요 구역,
 * 분실 처리 항목은 "분실 조치"(구역 이름 "조치 필요" 와 겹치지 않는다), 구역 안에서 기한 지남(주황 숫자) → 건수가 있는 항목 → 0건(13-378 ·
 * 리뷰 R-310). 접힌 구역에는 건수가 있는 항목만 6개까지, 0건 항목과 넘은 항목은 버튼을 눌러야 보인다.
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
    // 접힌 처음 모습 — 0건 항목은 없고, 버튼 글이 접힌 수와 같다. 접힌 것이 모두 0건이면 "0건 항목 n개", 할 일이 섞여 있으면 "+n"
    await expect(card.locator('.today-card--zero')).toHaveCount(0)
    const folded: number[] = []
    for (const zone of await card.locator('.today__zone').all()) {
      const shown = await zone.locator('.today__cells > :not(button)').count()
      expect(shown).toBeLessThanOrEqual(6)
      const more = zone.locator('button.today__more')
      const text = (await more.count()) ? await more.locator('.today__more-num').innerText() : null
      if (text !== null) expect(text).toMatch(shown === 6 ? /^(\+\d+|0건 항목 \d+개)$/ : /^0건 항목 \d+개$/)
      folded.push(shown + (text === null ? 0 : Number(/\+(\d+)|항목 (\d+)개/.exec(text)!.slice(1).find(Boolean))))
    }
    await page.mouse.move(0, 0)
    await shot(page, `today-${width}-${theme}`)

    // 펼치면 접힌 수만큼 더 보인다
    await openToday(page)
    for (const [i, zone] of (await card.locator('.today__zone').all()).entries()) {
      await expect(zone.locator('.today__cells > :not(button)')).toHaveCount(folded[i]!)
    }
    const action = card.locator('.today__zone[data-zone="action"]')
    for (const label of ['판정 대기', '초기화 필요', '계약 갱신', '무상 수리 만료', '실사 미확인']) {
      await expect(action.locator('.today-card__label', { hasText: label })).toHaveCount(1)
    }
    await expect(card.locator('.today-card__label', { hasText: /^조치 필요$/ })).toHaveCount(0)

    // 구역 안 순서 — 주황 숫자(기한 지남) → 건수가 있는 항목 → 0건(13-378 ①)
    for (const zone of await card.locator('.today__zone').all()) {
      const ranks = await zone.locator('.today__cells > :not(button)').evaluateAll((els) => els.map((e) => {
        const num = e.querySelector('.today-card__num')
        if (!num) return 1
        return num.textContent === '0' ? 2 : num.classList.contains('is-warn') ? 0 : 1
      }))
      expect(ranks).toEqual([...ranks].sort((x, y) => x - y))
    }

    expect(await overflowsX(page)).toBe(false)
    await shot(page, `today-open-${width}-${theme}`)
    expect(errors).toEqual([])
  })
}
