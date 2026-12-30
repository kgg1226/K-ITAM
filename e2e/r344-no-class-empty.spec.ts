import { expect, test, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-344(03-decisions 13-396 ③, screens/lifecycle "등록된 분류가 없을 때" · screens/integrity "CSV 가져오기 — 자산") —
 * 등록된 분류가 없으면 자산 등록의 분류 칸 아래와 CSV 가져오기의 분류 선택 위치에 "분류 추가" 링크가 있고, 누르면 분류 추가 칸이 열린다.
 * 분류가 하나도 없는 DB 에서만 볼 수 있어 `empty` 프로젝트가 돌린다(playwright.config.ts). 분류를 만들지 않는다.
 * 분류 수정 권한이 없을 때 링크가 없는 것은 같은 판정(`canManageClassification`)의 서버 화면이라 r133 의 일반 사용자 확인과 같다.
 * 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r344/).
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

test.beforeEach(async ({ page }) => {
  const classes = (await (await page.request.get('/api/classification/classes')).json()) as unknown[]
  test.skip(classes.length > 0, '분류가 있는 DB — 빈 DB 프로젝트에서만 확인한다')
})

test('자산 등록 — 등록된 분류가 없으면 "분류 추가" 링크가 분류 추가 칸을 연다 (R-344)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/assets/new')
  await expect(page.locator('.asset-form')).toContainText('등록된 분류가 없습니다.')
  const link = page.getByRole('link', { name: '분류 추가', exact: true })
  await expect(link).toHaveAttribute('href', '/ko/settings/classification?new=1')
  await shot(page, 'asset-new-empty-1280')
  await link.click()
  await expect(page).toHaveURL(/\/ko\/settings\/classification\?new=1$/)
  await expect(page.getByLabel('분류 코드', { exact: false }).first()).toBeVisible()
  expect(errors).toEqual([])
})

test('CSV 가져오기 — 최하위 분류가 없으면 "분류 추가" 링크가 분류 추가 칸을 연다 (R-344)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.goto('/ko/import?kind=asset')
  const box = page.locator('.import__template')
  await expect(box).toContainText('최하위 분류가 없습니다.')
  await expect(box).not.toContainText('분류에서 먼저 만드십시오')
  const link = box.getByRole('link', { name: '분류 추가', exact: true })
  await expect(link).toHaveAttribute('href', '/ko/settings/classification?new=1')
  await shot(page, 'import-empty-1280')
  await link.click()
  await expect(page).toHaveURL(/\/ko\/settings\/classification\?new=1$/)
  expect(errors).toEqual([])
})
