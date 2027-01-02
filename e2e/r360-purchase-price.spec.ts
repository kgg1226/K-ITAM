import { expect, test } from '@playwright/test'
import { uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * **자산 등록에서 구매가를 함께 입력하고, 자산 상세의 구매 정보는 값 한 줄 + "수정" 으로 여닫는다**(03-decisions 13-407 · 리뷰 R-360,
 * screens/cost "다른 화면에 더하는 칸", 기준 그림 `docs/design/mockup/asset-purchase-1231/`). 테스트 계정은 최고 관리자(`cost` 수정)다.
 * 이름은 지어낸 것이다(03-decisions 13-150). 만든 자산은 지우지 않는다(이름에 태그).
 */
test('한 번의 등록으로 취득일 · 구매가가 저장되고, 상세는 값을 한 번만 보이며 "수정" 으로 열고 닫는다', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/assets/new')
  // 제목 아래 설명 문장은 없다(13-407 ④)
  await expect(page.getByText('분류를 먼저 선택하면')).toHaveCount(0)
  // 분류를 고른다 — 분류 없이 저장하면 확인 한 줄이 먼저 나온다(13-396 ③)
  // 분류는 이 테스트가 만든다 — 앞서 돈 파일이 분류를 남겼는지에 기대지 않는다(샤드 경계가 바뀌면 빈 DB 뒤에 돈다)
  const made = await page.request.post('/api/classification/classes', {
    headers: { origin: 'http://localhost:3000' }, data: { parentId: null, name: `E2E 구매가 분류 ${tag}`, code: await unusedClassCode(page, 'P') },
  })
  expect(made.status(), '분류 만들기').toBe(201)
  const clsId = ((await made.json()) as { id: string }).id
  await page.reload()
  await page.getByLabel('이름', { exact: true }).fill(`E2E 구매가 노트북 ${tag}`)
  const cls = page.getByLabel('분류', { exact: true })
  await cls.selectOption(clsId)
  const price = page.getByLabel('구매가(원)')
  await expect(price).toHaveAttribute('inputmode', 'numeric')
  // 숫자만 남는다 — 입력 중에는 쉼표를 넣지 않는다
  await price.fill('1,890,000')
  await expect(price).toHaveValue('1890000')
  await page.getByRole('textbox', { name: '취득일' }).fill('2026/12/30')

  // 저장이 400 이면 적은 값은 그대로 남는다(서버의 판정 메시지만 보인다)
  await page.route('**/api/lifecycle/assets', (r) => r.request().method() === 'POST'
    ? r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: '구매가는 0 이상의 원 단위 정수로 입력하십시오.' }) })
    : r.continue())
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.getByText('구매가는 0 이상의 원 단위 정수로 입력하십시오.')).toBeVisible()
  await expect(price).toHaveValue('1890000')
  await expect(page.getByRole('textbox', { name: '취득일' })).toHaveValue('2026/12/30')
  await page.unroute('**/api/lifecycle/assets')

  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)

  // 상세 — 값 한 줄, 입력 칸은 접혀 있다(같은 값을 두 번 보이지 않는다)
  const box = page.getByRole('region', { name: '구매 정보' })
  await expect(box.locator('.purchase__value')).toHaveText('2026/12/30 · ₩1,890,000')
  await expect(box.locator('.tag')).toHaveText('개별 입력')
  await expect(box.getByLabel('구매가(원)')).toBeHidden()
  const edit = box.getByRole('button', { name: '구매 정보 수정' })
  await expect(edit).toHaveText('수정')
  await expect(edit).toHaveAttribute('aria-expanded', 'false')
  // 변경 이력이 생성과 구매 정보의 2건인 것은 DB 테스트(asset-new-acquired.db.test)가 본다

  // 열면 구매가 칸으로 초점, 취소하면 적은 값을 버리고 버튼으로 초점
  await edit.click()
  await expect(edit).toHaveAttribute('aria-expanded', 'true')
  const boxPrice = box.getByLabel('구매가(원)')
  await expect(boxPrice).toBeFocused()
  await expect(boxPrice).toHaveValue('1890000')
  await boxPrice.fill('5')
  await box.getByRole('button', { name: '취소' }).click()
  await expect(boxPrice).toBeHidden()
  await expect(edit).toBeFocused()
  await expect(edit).toHaveAttribute('aria-expanded', 'false')
  await edit.click()
  await expect(boxPrice).toHaveValue('1890000')

  // 저장에 실패하면 칸을 닫지 않는다
  await page.route('**/api/cost/assets/*/purchase', (r) =>
    r.fulfill({ status: 400, contentType: 'application/json', body: JSON.stringify({ message: '취득일은 YYYY-MM-DD 로 입력하십시오.' }) }))
  await boxPrice.fill('2000000')
  await box.getByRole('button', { name: '저장' }).click()
  await expect(box.getByRole('alert')).toHaveText('취득일은 YYYY-MM-DD 로 입력하십시오.')
  await expect(boxPrice).toBeVisible()
  await expect(boxPrice).toHaveValue('2000000')
  await page.unroute('**/api/cost/assets/*/purchase')

  // 저장하면 칸을 닫고, 버튼으로 초점, 값 줄 끝에 "저장했습니다." 를 한 번
  await box.getByRole('button', { name: '저장' }).click()
  await expect(box.locator('.purchase__done')).toHaveText('저장했습니다.')
  await expect(boxPrice).toBeHidden()
  await expect(edit).toBeFocused()
  await expect(box.locator('.purchase__value')).toHaveText('2026/12/30 · ₩2,000,000')
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r360-detail-saved-1280.png`, fullPage: true })
  // 일부러 돌려준 400 두 번의 자원 오류 줄만 있다
  expect(errors.filter((e) => !/status of 400/.test(e))).toEqual([])
})
