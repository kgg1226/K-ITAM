import { expect, test, type Page } from '@playwright/test'

/**
 * 날짜 칸 하나 — 글자로 치거나 옆 달력 단추로 고른다(03-decisions 13-57, 리뷰 R-40).
 *
 * 브라우저 기본 달력 창은 페이지 밖(브라우저가 그리는 것)이라 Playwright 가 누를 수 없다. 그래서 두 가지를 나눠 본다.
 * ① 달력 단추가 숨은 날짜 칸의 `showPicker()` 를 지금 값으로 부르는지(부름을 기록하도록 바꿔 둔다 — 창은 열리지 않는다).
 * ② 달력에서 고른 것과 같은 일 — 숨은 날짜 칸에 값이 들어오고 `change` 가 난다 — 을 일으켜, 글자 칸 · 저장 · 거르기가 따라오는지.
 */

/** `showPicker()` 를 부름 기록으로 바꾼다 — "칸 타입:그때 값" */
async function recordPicker(page: Page) {
  await page.addInitScript(() => {
    const w = window as unknown as { __picker: string[] }
    w.__picker = []
    HTMLInputElement.prototype.showPicker = function showPicker(this: HTMLInputElement) {
      w.__picker.push(`${this.type}:${this.value}`)
    }
  })
}
const picked = (page: Page) => page.evaluate(() => (window as unknown as { __picker: string[] }).__picker)

/** 달력에서 고른 것처럼 — 숨은 날짜 칸(그 칸의 묶음 안)에 값을 넣는다 */
async function choose(page: Page, fieldId: string, iso: string) {
  await page.locator(`.date-field:has(#${fieldId}) .date-field__native`).fill(iso, { force: true })
}

test('자산 수정 — 달력 단추가 지금 값에서 달력을 열고, 다른 해 · 달을 고르면 yyyy/mm/dd 로 적혀 저장된다', async ({ page }) => {
  await recordPicker(page)
  const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, eolUntil: null }
  const made = await page.request.post('/api/lifecycle/assets', {
    data: { name: `E2E 달력 ${Date.now()}`, classId: null, attrs: {}, warrantyUntil: '2026-11-25', ...blank },
  })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }

  await page.goto(`/ko/assets/${id}/edit`)
  const text = page.getByLabel('무상 수리(보증) 만료', { exact: true })
  await expect(text).toHaveValue('2026/11/25')
  // 단추는 칸 이름을 앞에 붙여 읽는다 · Tab 으로 글자 칸 다음에 닿는다(숨은 달력 칸은 Tab 에서 빠진다)
  const pick = page.getByRole('button', { name: '무상 수리(보증) 만료 달력에서 고르기' })
  await text.focus()
  await page.keyboard.press('Tab')
  await expect(pick).toBeFocused()
  await page.keyboard.press('Enter')
  expect(await picked(page)).toEqual(['date:2026-11-25'])

  // 달력에서 2024년 3월 15일 — 해와 달이 모두 다르다
  await choose(page, 'warranty', '2024-03-15')
  await expect(text).toHaveValue('2024/03/15')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${id}$`))
  // 라이프사이클 ◆ 아래 날짜(13-252 · 리뷰 R-190 — 예전 끝나는 날 칸)
  await expect(page.locator('.asset-life__mark').filter({ hasText: '2024/03/15' })).toBeVisible()
  const saved = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { warrantyUntil: string }
  expect(saved.warrantyUntil).toBe('2024-03-15')

  // 글자로 쳐도 된다(지금과 같다)
  await page.goto(`/ko/assets/${id}/edit`)
  await page.getByLabel('무상 수리(보증) 만료', { exact: true }).fill('2025/07/01')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page.locator('.asset-life__mark').filter({ hasText: '2025/07/01' })).toBeVisible()
})

test('거르기 폼 — 달력에서 고르면 곧바로 거르고(S-1), 달 칸은 달력도 달 단위다', async ({ page }) => {
  await recordPicker(page)
  // 변경 이력 기간 — 날짜
  await page.goto('/ko/settings/changes')
  await page.getByRole('button', { name: '시작일 달력에서 고르기' }).click()
  expect(await picked(page)).toEqual(['date:'])
  await choose(page, 'from', '2024-03-15')
  await expect(page).toHaveURL(/from=2024-03-15/)
  await expect(page.getByLabel('시작일', { exact: true })).toHaveValue('2024/03/15')

  // 비용 화면 기간 — 달
  await page.goto('/ko/costs')
  await page.getByRole('button', { name: '시작 달 달력에서 고르기' }).click()
  expect((await picked(page)).at(-1)).toMatch(/^month:/)
  await choose(page, 'from', '2025-02')
  await expect(page).toHaveURL(/from=2025-02/)
  await expect(page.getByLabel('시작 달', { exact: true })).toHaveValue('2025/02')
})
