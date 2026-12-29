import { expect, test, type Page } from '@playwright/test'
import { overflowsX, watchErrors } from './helpers'

/**
 * 리뷰 R-180 — 즉시 내보내기의 결과를 좁은 화면에서도 낱말 중간에서 끊지 않는다.
 * 결과 카드는 R-330(13-390 ①)에서 없어지고 버튼 아래 완료 한 줄이 되었다 — 그 한 줄이 390px 에서도 한 줄로 남는지 본다.
 * 파일별 행 수 · SHA-256 은 zip 안의 목록.txt 에 있다(evidence.spec 이 확인).
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r180/).
 */

/** 글자가 몇 줄에 걸쳐 있는지 — 텍스트 범위 상자의 서로 다른 top 수. */
async function lineCount(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((el) => {
    const r = document.createRange(); r.selectNodeContents(el)
    return new Set([...r.getClientRects()].filter((b) => b.width > 0).map((b) => Math.round(b.top))).size
  })
}

for (const width of [390, 1280]) {
  test(`다운로드 완료 한 줄 — ${width}px 에서 파일명을 끊지 않는다(R-180 · R-330)`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/exports')
    const form = page.locator('.exports__new')
    await form.getByRole('checkbox', { name: /비용/ }).first().check()
    await Promise.all([page.waitForEvent('download', { timeout: 30_000 }), form.getByRole('button', { name: '다운로드' }).click()])
    const done = form.locator('.exports__done')
    await expect(done).toContainText('다운로드함 · K-ITAM_내보내기_')
    expect(await lineCount(page, '.exports__done')).toBe(1)
    expect(await overflowsX(page)).toBe(false)
    expect(errors).toEqual([])

    if (process.env.SHOT_DIR) {
      for (const theme of width === 390 ? ['light', 'dark'] : ['light']) {
        await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
        await form.screenshot({ path: `${process.env.SHOT_DIR}/r180-export-result-${theme}-${width}.png` })
      }
    }
  })
}
