import { expect, test } from '@playwright/test'
import { overflowsX, uniqueTag } from './helpers'

/**
 * 리뷰 R-166 — 폐기 목록의 폐기 일시가 시각까지 잘리지 않는다("2026/12/13 16:47").
 * 1280 · 390px, 밝은 · 어두운. 폐기한 자산은 이 테스트가 만든다(지어낸 이름). 캡처는 `SHOT_DIR` 이 있을 때만 —
 * 다른 테스트의 줄이 섞이지 않게 빈 캡처 DB 로 띄운 서버에서 찍는다.
 */
const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('폐기 목록 — 폐기 일시가 1280 · 390px 에서 시각까지 칸 안에 다 들어간다(리뷰 R-166)', async ({ page }) => {
  const tag = uniqueTag(6)
  for (const [i, name] of ['예시 디자인팀 노트북', '예시 개발팀 모니터'].entries()) {
    const serial = `E2E-R166-${tag}-${i}`
    const made = await page.request.post('/api/lifecycle/assets', { data: { name: `${name} ${tag}`, serial, classId: null, ...blank } })
    expect(made.status()).toBe(201)
    const { id } = (await made.json()) as { id: string }
    const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }
    const done = await page.request.post(`/api/lifecycle/assets/${id}/action`, {
      data: { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: serial, reason: '예시 — 수리 불가' },
    })
    expect(done.ok()).toBe(true)
  }
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/ko/disposed')
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      const wrap = page.getByRole('region', { name: '폐기한 자산' })
      const rows = wrap.locator('tbody tr').filter({ hasText: tag })
      await expect(rows).toHaveCount(2)
      for (const r of await rows.all()) {
        const at = r.locator('td').first()
        await expect(at).toHaveText(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/)
        expect(await at.evaluate((el) => el.scrollWidth <= el.clientWidth), `${theme} ${width}px 폐기 일시`).toBe(true)
      }
      // 1280px 은 확인서 열까지 가로 스크롤 없이(R-63 다 그대로), 390px 은 표만 옆으로 민다
      expect(await wrap.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(width === 1280)
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (process.env.SHOT_DIR && !(theme === 'dark' && width === 390)) {
        await page.locator('section.disposed').screenshot({ path: `${process.env.SHOT_DIR}/r166-disposed-date-${theme}-${width}.png` })
      }
    }
  }
})
