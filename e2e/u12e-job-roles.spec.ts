import { expect, test, type Page } from '@playwright/test'
import { overflowsX } from './helpers'

/**
 * 직무 및 보안 등급(03-decisions ⑩ S-2 · S-4, 정본 Ex09, step-U U-12e) — 좌측 표 + 우측 수정 칸.
 * 머리의 "직무 추가" 가 오른쪽에 새 직무 칸을 열고, 표에서 직무 이름을 누르면 오른쪽에 수정 칸과 기본 라이선스 조각이 온다.
 * 표의 열은 직무 · 인원 · 보안 등급 · 보안 등급 적용 자산 — 점수는 수정 칸에서만 보인다(03-decisions 7-2).
 * 점수를 바꾸면 물려받은 자산이 함께 바뀌니 영향 건수를 먼저 보이고 저장을 한 번 더 누르게 한다(03-flows).
 * 빈 DB 를 전제하지 않는다 — 이름에 시각 꼬리를 달아 자기가 만든 직무만 본다. 실제 개인정보를 쓰지 않는다.
 */

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function holderWithAsset(page: Page, roleId: string, tag: string) {
  const person = await page.request.post('/api/directory/people', {
    data: { email: `e2e-u12e-${tag}@asset-ledger.local`, name: `E2E 직무원 ${tag}`, orgId: null, jobRoleId: roleId },
  })
  expect(person.status()).toBe(201)
  const { id: holderId } = (await person.json()) as { id: string }
  const made = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 직무 자산 ${tag}`, classId: null, ...blank } })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }
  // 할당하면 사용자 직무의 등급을 물려받는다(03-flows 2)
  expect((await page.request.post(`/api/lifecycle/assets/${id}/action`, { data: { action: 'ASSIGN', holderId } })).status()).toBe(204)
}

test('직무 화면 — "직무 추가" 로 만들고, 표에서 고르면 오른쪽 수정 칸 · 점수를 바꾸면 영향 건수를 보이고 한 번 더 누른다', async ({ page }) => {
  const tag = String(Date.now()).slice(-6)
  const name = `E2E 분석가 ${tag}`
  await page.goto('/ko/settings/job-roles')

  // 아무것도 고르지 않으면 오른쪽은 안내만
  const side = page.getByRole('complementary', { name: '직무 수정 영역' })
  await expect(side).toContainText('표에서 직무를 고르면')

  // 머리의 주 버튼 — 오른쪽에 새 직무 칸(S-2)
  await page.getByRole('link', { name: '직무 추가' }).click()
  await expect(page).toHaveURL(/new=1/)
  const add = side.getByRole('form', { name: '새 직무' })
  await add.getByLabel('직무', { exact: true }).fill(name)
  await add.getByRole('group', { name: 'C 기밀성' }).getByRole('button', { name: '3' }).click()
  await expect(add.getByRole('group', { name: 'C 기밀성' }).getByRole('button', { name: '3' })).toHaveAttribute('aria-pressed', 'true')
  await add.getByRole('button', { name: '추가' }).click()
  await expect(page).not.toHaveURL(/new=1/)

  const row = page.getByRole('row', { name: new RegExp(name) })
  await expect(row).toBeVisible()
  // 표는 등급만 — 점수 단추는 표에 없다
  await expect(row.getByRole('button')).toHaveCount(0)
  await expect(row.locator('td.num').first()).toHaveText('0')

  // 사람 하나에 자산 하나를 할당 → 인원 1 · 보안 등급 적용 자산 1
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  await holderWithAsset(page, roles.find((r) => r.name === name)!.id, tag)
  await page.reload()
  await expect(row.locator('td.num')).toHaveText(['1', '1'])

  // 이름을 누르면 오른쪽에 수정 칸 + 기본 라이선스 조각, 고른 줄 표시
  await row.getByRole('link', { name }).click()
  await expect(row.getByRole('link', { name })).toHaveAttribute('aria-current', 'true')
  const edit = side.getByRole('form', { name: `${name} 직무 수정` })
  await expect(edit).toBeVisible()
  await expect(side.getByRole('region', { name: `${name} 기본 라이선스` })).toBeVisible()
  await expect(edit.getByRole('note')).toContainText('자산 1건의 점수가 함께 바뀝니다')

  // 점수를 바꾸고 저장 → 한 번 더 누르게 한다
  await edit.getByRole('group', { name: 'I 무결성' }).getByRole('button', { name: '2' }).click()
  await edit.getByRole('button', { name: '저장' }).click()
  await expect(edit.getByRole('alert')).toHaveText('1건의 자산 등급이 함께 바뀝니다. 계속할까요?')
  await edit.getByRole('button', { name: '확인하고 저장' }).click()
  await expect(side.getByRole('status')).toHaveText('1건의 자산 등급을 함께 바꿨습니다.')

  // 같은 이름을 다시 누르면 고르기가 풀린다
  await row.getByRole('link', { name }).click()
  await expect(page).not.toHaveURL(/role=/)
  await expect(side.getByRole('form')).toHaveCount(0)
})

test('390px — 직무 화면이 옆으로 밀리지 않고, 수정 칸이 표 아래로 내려온다', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto('/ko/settings/job-roles?new=1')
  const table = page.locator('.split-pane__main')
  const side = page.getByRole('complementary', { name: '직무 수정 영역' })
  await expect(side.getByRole('form', { name: '새 직무' })).toBeVisible()
  expect((await side.boundingBox())!.y).toBeGreaterThan((await table.boundingBox())!.y)
  expect(await overflowsX(page)).toBe(false)
})
