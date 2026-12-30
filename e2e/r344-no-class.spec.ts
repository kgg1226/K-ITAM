import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, unusedClassCode, watchErrors } from './helpers'

/**
 * 리뷰 R-344(03-decisions 13-396 ③, screens/lifecycle "분류 없이 등록할 때") — 분류를 선택하지 않고 저장을 누르면 저장하지 않고
 * 분류 칸 아래 한 줄과 버튼 이름 "분류 없이 등록" 으로 한 번 확인한다. 분류를 선택하면 한 줄이 사라지고 이름이 돌아온다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 분류를 고른다. 등록된 분류가 없을 때의 링크는 `r344-no-class-empty.spec.ts`(빈 DB).
 * 이름은 지어낸 값이다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r344/).
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

test('분류 없이 저장하면 한 번 확인하고, "분류 없이 등록" 으로 GEN- 자산이 생긴다 (R-344)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const made = await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 분류 ${tag}`, code: await unusedClassCode(page, 'N') } })
  expect(made.status()).toBe(201)
  const cls = (await made.json()) as { id: string }
  const name = `E2E 분류 없는 노트북 ${tag}`

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/assets/new')
  await page.getByLabel('이름', { exact: true }).fill(name)
  const save = page.locator('.asset-form__buttons button[type=submit]')
  await expect(save).toHaveText('저장')
  await save.click()
  // 저장하지 않는다 — 주소 그대로, 한 줄은 role=alert, 초점은 버튼에
  const warn = page.getByRole('alert').filter({ hasText: '분류 없음' })
  // 양식이 {분류} 로 시작하면 GEN- 안내까지(기본 양식). 다른 테스트가 양식을 바꿨을 수 있어 둘 다 받는다 — 문구 자체는 단위 테스트가 본다
  await expect(warn).toHaveText(/^분류 없음( · 자산번호가 GEN- 으로 시작합니다)?$/)
  const gen = (await warn.textContent())!.includes('GEN-')
  await expect(save).toHaveText('분류 없이 등록')
  await expect(save).toBeFocused()
  // 초점이 남는 버튼이 한 줄을 설명으로 읽는다(보일 때만 연결)
  await expect(save).toHaveAccessibleDescription(/^분류 없음/)
  await expect(page).toHaveURL(/\/ko\/assets\/new$/)
  const listed = await page.request.get(`/api/lifecycle/assets?q=${encodeURIComponent(name)}`)
  if (listed.ok()) expect(JSON.stringify(await listed.json())).not.toContain(name)
  await shot(page, 'no-class-warn-1280')

  // 분류를 선택하면 한 줄이 사라지고 이름이 돌아온다. 다시 비우고 저장하면 다시 묻는다
  const pick = page.getByLabel('분류', { exact: true })
  await pick.selectOption(cls.id)
  await expect(warn).toHaveCount(0)
  await expect(save).toHaveText('저장')
  await expect(save).not.toHaveAttribute('aria-describedby')
  await pick.selectOption('')
  await save.click()
  await expect(save).toHaveText('분류 없이 등록')

  await save.click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  const id = page.url().split('/').pop()!
  const asset = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string; classId: string | null }
  expect(asset.classId).toBeNull()
  if (gen) expect(asset.assetNo).toMatch(/^GEN-/)
  expect(errors).toEqual([])
})

test('분류를 선택하면 확인 없이 바로 저장한다, 수정 화면에는 확인이 없다 (R-344)', async ({ page }) => {
  const tag = uniqueTag(5)
  const cls = (await (await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 분류 ${tag}`, code: await unusedClassCode(page, 'N') } })).json()) as { id: string }
  await page.goto('/ko/assets/new')
  await page.getByLabel('이름', { exact: true }).fill(`E2E 분류 있는 노트북 ${tag}`)
  await page.getByLabel('분류', { exact: true }).selectOption(cls.id)
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)

  const id = page.url().split('/').pop()!
  await page.goto(`/ko/assets/${id}/edit`)
  await page.getByLabel('분류', { exact: true }).selectOption('')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${id}$`))
})
