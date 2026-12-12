import { expect, test } from '@playwright/test'

/**
 * 대시보드 오늘 할 일 카드의 보조 줄(01-structure R-145, QA 순회 2026-12-12 #7, screens 대시보드 "숫자 아래에 보조 설명 한 줄 + '목록 보기 →'").
 * 줄이 바뀌어도 구분점 "·" 가 줄 끝에 홀로 남지 않는다 — 구분점은 "목록 보기 →" 와 같은 줄에 있다. 문구는 그대로다.
 */

const LABELS = ['분실 자산', '초기화 필요', '30일 안에 만료', '실사 미확인']

for (const width of [1280, 1440, 390]) {
  test(`오늘 할 일 보조 줄의 구분점이 목록 보기와 같은 줄에 있다 — ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko')
    for (const label of LABELS) {
      const sub = page.getByRole('region', { name: label }).locator('.today-card__sub')
      await expect(sub).toHaveText(/^\S.* · 목록 보기 →$/)
      // 구분점 글자와 링크의 세로 위치를 잰다 — 같은 줄이면 top 이 같다
      const [dotTop, linkTop] = await sub.evaluate((p) => {
        const more = p.querySelector('.today-card__more')!
        const text = more.firstChild!
        const range = document.createRange()
        range.setStart(text, 0)
        range.setEnd(text, 1)
        return [range.getBoundingClientRect().top, more.querySelector('a')!.getBoundingClientRect().top]
      })
      expect(Math.abs(dotTop - linkTop), `${label} ${width}px`).toBeLessThan(2)
    }
    if (process.env.SHOT_DIR) {
      await page.locator('.dash__today').screenshot({ path: `${process.env.SHOT_DIR}/r145-today-${width}.png` })
    }
  })
}
