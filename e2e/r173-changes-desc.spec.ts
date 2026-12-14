import { expect, test } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-173 — 변경 이력 머리 설명에서 "자산과" 를 빼고 자산 이력의 위치를 덧붙인다(03-decisions 13-238 ②).
 * 이 화면은 자산 밖의 변경만 보인다(screens "변경 이력"). 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r173/).
 */
const DESC = '설정의 변경 내역(수행자, 시각, 변경 내용)을 기록합니다. 기록은 수정하거나 삭제할 수 없습니다. 자산의 변경은 자산 상세의 변경 이력에서 봅니다.'

for (const width of [1280, 390]) {
  test(`변경 이력 — 머리 설명이 결정 문구와 같다(R-173, ${width}px)`, async ({ page }) => {
    const errors = watchErrors(page)
    await page.setViewportSize({ width, height: 900 })
    await page.goto('/ko/settings/changes')
    await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })

    const head = page.locator('.page-head').first()
    await expect(head.getByRole('heading', { name: '변경 이력' })).toBeVisible()
    await expect(head.locator('.page-head__text > p')).toHaveText(DESC)
    await expect(page.getByText('자산과 설정의 변경 내역')).toHaveCount(0)

    // 좁은 폭에서도 가로로 넘치지 않는다
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(0)

    if (process.env.SHOT_DIR) {
      await page.screenshot({ path: `${process.env.SHOT_DIR}/r173-changes-desc-light-${width}.png` })
    }
    expect(errors).toEqual([])
  })
}
