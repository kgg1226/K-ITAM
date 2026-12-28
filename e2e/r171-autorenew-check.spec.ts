import { expect, test, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-171 — 계약 등록 · 수정의 "자동 갱신" 체크 칸이 1280px 에서 같은 줄 갱신일 **입력 칸** 높이에 온다(이름표 높이가 아니라).
 * 390px 은 한 칸씩 쌓이는 예전 모양 그대로이고 문서 폭이 화면 폭을 넘지 않는다.
 * 수정 화면에 쓸 계약 하나를 이 테스트가 만든다(지어낸 이름). 캡처는 `SHOT_DIR` 이 있을 때만.
 */
async function checkCenterInRenewBox(page: Page) {
  const box = await page.locator('#renewDate').boundingBox()
  const check = await page.locator('label.contract-form__check input[type=checkbox]').boundingBox()
  expect(box && check).toBeTruthy()
  const center = check!.y + check!.height / 2
  expect(center).toBeGreaterThan(box!.y)
  expect(center).toBeLessThan(box!.y + box!.height)
}

test('계약 등록 · 수정 — "자동 갱신" 체크가 1280px 에서 갱신일 입력 칸 높이에 있고, 390px 은 넘치지 않는다(리뷰 R-171)', async ({ page }) => {
  const errs = watchErrors(page)
  const tag = uniqueTag(6)
  const asset = await page.request.post('/api/lifecycle/assets', {
    data: {
      name: `예시 노트북 R171 ${tag}`, classId: null, serial: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    },
  })
  expect(asset.status()).toBe(201)
  const made = await page.request.post('/api/cost/contracts', {
    data: {
      name: `예시 유지보수 계약 ${tag}`, vendor: '예시 공급사', cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
      startDate: '2026-12-01', endDate: '2027-11-30', renewDate: null, autoRenew: true,
      assetIds: [(await asset.json()).id],
    },
  })
  expect(made.status()).toBe(201)
  const { id } = await made.json()

  for (const [name, url] of [['new', '/ko/contracts/new'], ['edit', `/ko/contracts/${id}/edit`]] as const) {
    for (const theme of ['light', 'dark'] as const) {
      for (const width of [1280, 390]) {
        await page.setViewportSize({ width, height: 900 })
        await page.goto(url)
        if (theme === 'dark') await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        if (name === 'new') {
          await page.fill('#name', `예시 유지보수 계약 ${tag}`)
          await page.fill('#startDate', '2026/12/01')
          await page.locator('#startDate').blur()
        }
        await expect(page.locator('label.contract-form__check')).toHaveText('자동 갱신')
        if (width === 1280) await checkCenterInRenewBox(page)
        else expect(await overflowsX(page)).toBe(false)
        if (process.env.SHOT_DIR && name === 'new' && !(theme === 'dark' && width === 390)) {
          await page.locator('.contract-form__grid').first().screenshot({ path: `${process.env.SHOT_DIR}/r171-autorenew-${theme}-${width}.png` })
        }
      }
    }
  }
  // 체크 동작은 그대로 — 눌러서 켜고 끈다
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/contracts/${id}/edit`)
  const box = page.locator('label.contract-form__check input[type=checkbox]')
  await expect(box).toBeChecked()
  await page.locator('label.contract-form__check').click()
  await expect(box).not.toBeChecked()
  expect(errs).toEqual([])
})
