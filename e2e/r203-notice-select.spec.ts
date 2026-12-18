import { expect, test } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-203 — 최고 관리자 설정 › 접속 위치(꺼짐)의 "공지 방법" 선택 칸과 "공지일" 칸이 앱 입력 칸 꼴(`.input` — 높이 32px · 테두리 1px · 둥근 모서리, design-system "입력")이다.
 * 옆 "공지일" 칸과 높이 · 테두리가 같은지 잰다. 1280 · 390, 밝은 · 어두운. 기록이 켜진 DB 에서는 세 칸이 없으므로 건너뛴다.
 * 캡처는 `SHOT_DIR` 이 있을 때만.
 */
test('접속 위치 설정 — "공지 방법" 선택 칸이 공지일 칸과 같은 높이 · 테두리(R-203)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/admin/access-location')
  const method = page.getByLabel('공지 방법', { exact: true })
  test.skip(await method.count() === 0, '접속 위치 기록이 켜져 있어 세 칸이 없음')
  for (const theme of ['light', 'dark'] as const) {
    for (const w of [1280, 390]) {
      await page.setViewportSize({ width: w, height: 900 })
      await page.goto('/ko/admin/access-location')
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      const date = page.getByLabel('공지일', { exact: true })
      const [m, d] = await Promise.all([method, date].map((l) => l.evaluate((e) => {
        const s = getComputedStyle(e); const r = e.getBoundingClientRect()
        return { h: Math.round(r.height), border: s.borderTopWidth, radius: s.borderTopLeftRadius, weight: s.fontWeight }
      })))
      expect(Math.abs(m.h - d.h), `${theme} ${w} 높이 ${m.h} / ${d.h}`).toBeLessThanOrEqual(1)
      expect(m.h).toBe(32)
      expect(m.border).toBe(d.border)
      expect(m.border).toBe('1px')
      expect(m.radius).not.toBe('0px')
      expect(m.weight).toBe(d.weight)
      expect(await overflowsX(page)).toBe(false)
      if (process.env.SHOT_DIR) await page.locator('.access-setting__card').first().screenshot({ path: `${process.env.SHOT_DIR}/r203-${theme}-${w}.png` })
    }
  }
  expect(errors).toEqual([])
})
