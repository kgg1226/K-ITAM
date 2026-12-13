import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-163 — 자산 목록 "운영 상태" 카드 범례의 이름이 글자 중간에서 줄을 바꾸지 않는다.
 * 사이드바를 편 1280 · 1440px 과 390px 에서 범례 이름(사용 중 · 재고 · 수리 중 · 초기화 필요 · 분실)마다 높이가 글자 한 줄이고
 * 이름이 칸 안에 다 들어간다(잘리지 않음). 범례는 자산이 없어도 다섯 줄이다. 숫자가 큰 경우(공용 DB 전체 — 세 자리)와
 * 이 시험이 만든 분류 하나로 거른 경우(자산 셋, 한 자리) 둘 다 본다. 캡처는 거른 화면만, `SHOT_DIR` 이 있을 때만.
 */
async function seed(page: Page, tag: string): Promise<string> {
  const res = await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 범례 ${tag}`, code: await unusedClassCode(page, 'L') } })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  for (let i = 1; i <= 3; i++) {
    const a = await page.request.post('/api/lifecycle/assets', { data: {
      name: `범례 점검 노트북 ${i} ${tag}`, classId: id, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    } })
    expect(a.status()).toBe(201)
  }
  return id
}

test('운영 상태 범례 — 이름마다 한 줄, 1280 · 1440 · 390px 밝은 · 어두운 (R-163)', async ({ page }) => {
  test.setTimeout(90_000)
  const errors = watchErrors(page)
  const card = page.getByRole('region', { name: '운영 상태', exact: true })
  const cls = await seed(page, uniqueTag(5))
  for (const [theme, url] of [['light', '/ko/assets'], ['light', `/ko/assets?classId=${cls}`], ['dark', `/ko/assets?classId=${cls}`]] as const) {
    for (const width of [1280, 1440, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      const names = card.locator('.hw-donut__legend a')
      await expect(names).toHaveCount(5)
      const rows = await names.evaluateAll((els) => els.map((el) => {
        const r = el.getBoundingClientRect()
        const line = parseFloat(getComputedStyle(el).lineHeight)
        return { text: el.textContent, h: r.height, line, clipped: el.scrollWidth > Math.ceil(r.width) }
      }))
      for (const r of rows) {
        expect(r.h, `${url} ${theme} ${width}px "${r.text}" 한 줄`).toBeLessThanOrEqual(r.line + 1)
        expect(r.clipped, `${url} ${theme} ${width}px "${r.text}" 잘림`).toBe(false)
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (process.env.SHOT_DIR && url !== '/ko/assets' && width !== 390) await card.screenshot({ path: `${process.env.SHOT_DIR}/r163-status-${theme}-${width}.png` })
    }
  }
  expect(errors).toEqual([])
})
