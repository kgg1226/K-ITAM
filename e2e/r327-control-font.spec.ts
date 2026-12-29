import { expect, test } from '@playwright/test'

/**
 * 리뷰 R-327 — 버튼 · 입력 칸 · 선택 칸 · 글 칸이 운영체제 기본 글꼴이 아니라 본문 글꼴(--font)이나 고정폭 글꼴(--mono)이다.
 * 폼 컨트롤은 브라우저가 body 글꼴을 물려주지 않으므로 globals.css 의 `:where(button, input, select, textarea)` 규칙이 맡는다.
 * 너비를 정하지 않았던 검색 칸 · 날짜 칸 · IP 추가 칸은 글꼴을 바꾸기 전 너비(약 200px)를 유지한다.
 */
const PAGES = ['/ko/assets', '/ko/software', '/ko/contracts', '/ko/exports', '/ko/settings/ip', '/ko/people', '/ko/assets/new', '/ko/settings/changes']

for (const width of [1280, 390]) {
  test(`${width}px — 컨트롤이 본문 글꼴 또는 고정폭 글꼴 (R-327)`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    for (const path of PAGES) {
      await page.goto(path)
      await page.evaluate(() => document.fonts.ready)
      const bad = await page.evaluate(() => {
        const probe = (v: string) => { const s = document.createElement('span'); s.style.fontFamily = v; document.body.append(s); const f = getComputedStyle(s).fontFamily; s.remove(); return f }
        const ok = new Set([probe('var(--font)'), probe('var(--mono)')])
        return [...document.querySelectorAll('button, input, select, textarea')]
          .filter((e) => (e as HTMLElement).checkVisibility() && !['checkbox', 'radio', 'hidden', 'range'].includes((e as HTMLInputElement).type))
          .map((e) => ({ tag: e.tagName, cls: e.className.toString(), font: getComputedStyle(e).fontFamily }))
          .filter((c) => !ok.has(c.font))
      })
      expect(bad, path).toEqual([])
    }
  })
}

test('너비를 정하지 않았던 칸은 이전 너비를 유지한다 (R-327)', async ({ page }) => {
  for (const path of ['/ko/assets', '/ko/software', '/ko/contracts']) {
    await page.goto(path)
    const w = await page.locator('.filter-bar__form input[type=search]').evaluate((e) => e.getBoundingClientRect().width)
    expect(w, path).toBe(200)
  }
  await page.goto('/ko/settings/ip')
  for (const w of await page.locator('.ip-guard__add-field').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))) expect(w).toBe(200)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/assets/new')
  for (const w of await page.locator('.asset-form .date-field > .date-input').evaluateAll((els) => els.map((e) => e.getBoundingClientRect().width))) expect(w).toBe(200)
})
