import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-172(03-decisions 13-238 ①) — 계약 상세 합계 칸 "관리용 월간 비용" 금액 옆에 "· n개월 합"(n = 계약 개월 수)을 붙이고,
 * 설명은 "실제 지출은 결제한 금액의 합이고, 월간 비용은 결제 금액을 사용한 달마다 나눈 배분액의 합입니다." 다. 일회성 계약에는 꼬리가 없다.
 * 계약 둘(연 결제 12개월 · 일회성)을 이 테스트가 만든다(지어낸 이름). 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const NOTE = '실제 지출은 결제한 금액의 합이고, 월간 비용은 결제 금액을 사용한 달마다 나눈 배분액의 합입니다.'

async function contract(page: Page, assetId: string, name: string, cycle: 'ANNUAL' | 'ONETIME', endDate: string) {
  const res = await page.request.post('/api/cost/contracts', {
    data: {
      name, vendor: '예시 공급사', cycle, amount: '1200000', currency: 'KRW',
      startDate: '2026-12-01', endDate, renewDate: null, autoRenew: false, assetIds: [assetId],
    },
  })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

test('계약 상세 — 관리용 월간 비용 옆 "· 12개월 합" 과 고친 설명, 일회성은 꼬리 없음(리뷰 R-172)', async ({ page }) => {
  const errs = watchErrors(page)
  const tag = uniqueTag(6)
  const asset = await page.request.post('/api/lifecycle/assets', {
    data: {
      name: `예시 노트북 R172 ${tag}`, classId: null, serial: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    },
  })
  expect(asset.status()).toBe(201)
  const assetId = ((await asset.json()) as { id: string }).id
  const annual = await contract(page, assetId, `예시 유지보수 계약 ${tag}`, 'ANNUAL', '2027-11-30')
  const once = await contract(page, assetId, `예시 장비 구매 ${tag}`, 'ONETIME', '2026-12-01')

  const accrued = page.locator('.contract__sums .summary-band__item').filter({ hasText: '관리용 월간 비용' })
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto(`/ko/contracts/${annual}`)
      if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect(accrued).toHaveText('관리용 월간 비용 ₩1,200,000 · 12개월 합')
      await expect(accrued.locator('.summary-band__unit')).toHaveCSS('font-size', '13px')
      await expect(page.locator('.contract__sums .form-help')).toHaveText(NOTE)
      expect(await overflowsX(page)).toBe(false)
      if (process.env.SHOT_DIR && !(theme === 'dark' && width === 390)) {
        await page.locator('.contract__sums').screenshot({ path: `${process.env.SHOT_DIR}/r172-sums-${theme}-${width}.png` })
      }
    }
  }

  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/contracts/${once}`)
  await expect(accrued.locator('.summary-band__num')).toBeVisible()
  await expect(accrued.locator('.summary-band__unit')).toHaveCount(0)
  await expect(accrued).not.toContainText('개월 합')
  await expect(page.locator('.contract__sums .form-help')).toHaveText(NOTE)
  expect(errs).toEqual([])
})
