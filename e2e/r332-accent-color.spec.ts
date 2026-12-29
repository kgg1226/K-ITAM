import { expect, test } from '@playwright/test'

/**
 * 리뷰 R-332 — 체크 칸 · 라디오 버튼의 선택 색이 브라우저 기본색(파란색)이 아니라 강조색 토큰(--a700)이다.
 * globals.css 의 body 한 곳에 선언해 상속한다. 어두운 테마는 같은 토큰의 값이 바뀐다.
 * 테스트 계정은 최고 관리자라 일반 설정 "받을 알림" 에 체크 칸이 없다(끌 수 없는 종류는 접힌 한 줄, 13-391 · 리뷰 R-333) —
 * 선택할 수 있는 체크 칸이 있는 기록 › 내보내기의 대상 선택으로 확인한다.
 */
for (const theme of ['light', 'dark'] as const) {
  test(`${theme} — 기록 › 내보내기 대상 선택의 체크 칸이 강조색 (R-332)`, async ({ page, context, baseURL }) => {
    await context.addCookies([{ name: 'theme', value: theme, url: baseURL! }])
    await page.goto('/ko/exports')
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
