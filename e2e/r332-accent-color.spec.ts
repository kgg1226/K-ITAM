import { expect, test } from '@playwright/test'

/**
 * 리뷰 R-332 — 체크 칸 · 라디오 버튼의 선택 색이 브라우저 기본색(파란색)이 아니라 강조색 토큰(--a700)이다.
 * globals.css 의 body 한 곳에 선언해 상속한다. 어두운 테마는 같은 토큰의 값이 바뀐다.
 */
for (const theme of ['light', 'dark'] as const) {
  test(`${theme} — 일반 설정 "받을 알림" 의 체크 칸이 강조색 (R-332)`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL! }])
    await page.goto('/ko/settings')
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme)
    const boxes = page.locator('input[type=checkbox]:visible')
    await expect(boxes.first()).toBeVisible()
    const r = await page.evaluate(() => {
      const probe = document.createElement('span'); probe.style.color = 'var(--a700)'; document.body.append(probe)
      const token = getComputedStyle(probe).color; probe.remove()
      const seen = [...document.querySelectorAll<HTMLInputElement>('input[type=checkbox], input[type=radio]')]
        .filter((e) => e.checkVisibility())
        .map((e) => getComputedStyle(e).accentColor)
      return { token, seen }
    })
    expect(r.seen.length).toBeGreaterThan(0)
    expect(new Set(r.seen)).toEqual(new Set([r.token]))
  })
}
