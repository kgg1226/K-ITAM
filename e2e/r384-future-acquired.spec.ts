import { expect, test } from '@playwright/test'
import { kstToday } from '@/core/domain/day'
import { unusedClassCode, uniqueTag, watchErrors } from './helpers'

/**
 * **취득일의 미래 날짜는 저장하지 않는다**(03-decisions 13-427 · 리뷰 R-384, screens/cost "취득일의 미래 날짜"). 자산 등록과 자산 상세의
 * 구매 정보에서 미래 날짜를 저장하면 각 폼의 오류 줄에 "취득일 — 미래 날짜 불가" 가 보이고, 취득일 칸이 aria-invalid · 오류 줄과 이어지며
 * 초점이 그 칸으로 간다. 오늘 날짜로 고치면 저장된다. 저장 요청의 널 문자는 400 이다. 테스트 계정은 최고 관리자(`cost` 수정)다.
 * 이름은 지어낸 것이다(03-decisions 13-150). 만든 자산은 지우지 않는다(이름에 태그).
 */
const FUTURE = `${Number(kstToday().slice(0, 4)) + 6}/10/20`
const TODAY = kstToday().replaceAll('-', '/')
const MESSAGE = '취득일 — 미래 날짜 불가'

// 이 테스트가 만든 분류를 고른다 — 빈 DB 에서도, 다른 테스트가 필수 속성을 둔 분류를 앞에 만들어 두어도 같다
let classId = ''
test.beforeEach(async ({ page }) => {
  const code = await unusedClassCode(page, 'F')
  const res = await page.request.post('/api/classification/classes', {
    headers: { origin: 'http://localhost:3000' }, data: { parentId: null, name: `E2E 미래 취득 ${code}`, code },
  })
  expect(res.status()).toBeLessThan(300)
  classId = ((await res.json()) as { id: string }).id
})

test('자산 등록 — 미래 취득일은 오류 줄 · 칸 초점, 오늘로 고치면 등록된다', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/assets/new')
  await page.getByLabel('이름', { exact: true }).fill(`E2E 미래 취득 ${uniqueTag(6)}`)
  await page.getByLabel('분류', { exact: true }).selectOption(classId)
  // 구매 정보는 구매가가 있어야 값 줄에 보인다 — 함께 적는다
  await page.getByLabel('구매가(원)').fill('1390000')
  const day = page.getByRole('textbox', { name: '취득일' })
  await day.fill(FUTURE)
  await page.getByRole('button', { name: '저장' }).click()
  const line = page.locator('#asset-form-error')
  await expect(line).toHaveText(MESSAGE)
  await expect(line).toHaveAttribute('role', 'alert')
  await expect(day).toBeFocused()
  await expect(day).toHaveAttribute('aria-invalid', 'true')
  await expect(day).toHaveAttribute('aria-describedby', /asset-form-error/)
  await expect(page).toHaveURL(/\/ko\/assets\/new/)

  // 고치기 시작하면 틀림 표시를 끄고, 오늘 날짜는 저장된다
  await day.fill(TODAY)
  await expect(day).not.toHaveAttribute('aria-invalid', 'true')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('region', { name: '구매 정보' }).locator('.purchase__value')).toHaveText(`${TODAY} · ₩1,390,000`)
  expect(errors.filter((e) => !e.includes('400'))).toEqual([])
})

test('자산 상세 구매 정보 — 미래 취득일은 오류 줄 · 칸 초점, 오늘로 고치면 저장된다', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/assets/new')
  await page.getByLabel('이름', { exact: true }).fill(`E2E 미래 취득 상세 ${uniqueTag(6)}`)
  await page.getByLabel('분류', { exact: true }).selectOption(classId)
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)

  const box = page.getByRole('region', { name: '구매 정보' })
  await box.getByRole('button', { name: '구매 정보 입력' }).click()
  await box.getByLabel('구매가(원)').fill('1390000')
  const day = box.getByRole('textbox', { name: '취득일' })
  await day.fill(FUTURE)
  await box.getByRole('button', { name: '저장' }).click()
  const line = box.locator('.field-error[role=alert]')
  await expect(line).toHaveText(MESSAGE)
  await expect(day).toBeFocused()
  await expect(day).toHaveAttribute('aria-invalid', 'true')
  const describedBy = await day.getAttribute('aria-describedby')
  expect(describedBy).toBe(await line.getAttribute('id'))
  // 저장하지 않았다 — 값 줄은 그대로 "—"
  await expect(box.locator('.purchase__none')).toHaveText('—')

  await day.fill(TODAY)
  await expect(day).not.toHaveAttribute('aria-invalid', 'true')
  await box.getByRole('button', { name: '저장' }).click()
  await expect(box.locator('.purchase__value')).toHaveText(`${TODAY} · ₩1,390,000`)
})

test('저장 요청 본문의 널 문자는 400 이고 자산이 만들어지지 않는다', async ({ page }) => {
  const name = `E2E 널 ${uniqueTag(6)}\u0000`
  const res = await page.request.post('/api/lifecycle/assets', {
    headers: { origin: 'http://localhost:3000' },
    data: { name, serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null },
  })
  expect(res.status()).toBe(400)
  expect(((await res.json()) as { message: string }).message).toBe('사용할 수 없는 글자가 있습니다. 붙여 넣은 값을 삭제하고 직접 입력하십시오.')
})
