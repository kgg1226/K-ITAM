import { expect, test } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-132 — 기간이 거꾸로면(시작일 > 종료일) 변경 이력은 조회하지 않고 날짜 칸 아래에
 * "종료일이 시작일보다 앞섭니다." 를 보인다(03-decisions 13-229). 표 · 빈 목록 안내는 그리지 않는다.
 * 내보내기도 같은 규칙 · 같은 글이다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r132/).
 */
const MSG = '종료일이 시작일보다 앞섭니다.'

test('변경 이력 — 주소로 거꾸로 열면 안내가 보이고 표는 그리지 않는다(R-132)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/settings/changes?from=2026-12-31&to=2026-01-01')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const msg = page.locator('#period-err')
  await expect(msg).toHaveText(MSG)
  // 날짜 칸이 안내를 가리킨다
  await expect(page.locator('#from')).toHaveAttribute('aria-describedby', 'period-err')
  await expect(page.locator('#to')).toHaveAttribute('aria-describedby', 'period-err')
  await expect(page.locator('.changes__table')).toHaveCount(0)
  await expect(page.getByText('조건에 맞는 기록이 없습니다', { exact: false })).toHaveCount(0)
  // 대상 종류 버튼은 기간을 빼고 센다 — "전체 0" 하나로 줄지 않는다
  await expect(page.locator('.status-filter a, .status-filter button').first()).toBeVisible()
  // 12px · 붉은 글자
  const style = await msg.evaluate((e) => ({ size: getComputedStyle(e).fontSize, color: getComputedStyle(e).color }))
  expect(style.size).toBe('12px')
  const red = await page.evaluate(() => {
    const p = document.createElement('p'); p.style.color = 'var(--red)'; document.body.append(p)
    const c = getComputedStyle(p).color; p.remove(); return c
  })
  expect(style.color).toBe(red)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r132-changes-reversed-light-1280.png` })

  // 바른 기간이면 안내가 없고 표(또는 빈 목록 안내)가 돌아온다
  await page.goto('/ko/settings/changes?from=2026-01-01&to=2026-12-31')
  await expect(page.locator('#period-err')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('내보내기 — 같은 규칙 · 같은 글로 막는다(R-132, 13-229)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/exports?target=changes')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const form = page.locator('.exports__new')
  await form.getByRole('textbox', { name: '종료일' }).fill('2020/01/01')
  await form.getByRole('button', { name: '파일 생성' }).click()
  await expect(form.getByRole('alert')).toHaveText(MSG)
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r132-exports-reversed-light-1280.png` })
  expect(errors).toEqual([])
})
