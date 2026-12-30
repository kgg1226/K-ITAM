import { expect, test, type Page } from '@playwright/test'
import { ensureAdminPerson, overflowsX, pickPerson, watchErrors, uniqueTag } from './helpers'

/**
 * 자산의 관리 책임자를 보이는 곳과 등록 칸에서의 지정(03-decisions 13-98, 리뷰 R-53 — 03-flows 21 "자산 등록 · 수정 칸에서 지정할 때").
 *
 * - 테스트 계정은 최고 관리자라 등록 칸에 "관리 책임자" 고르기가 있다. 자기 임직원(계정과 이어진)을 고르면 **이관 대기**로 들어가고,
 *   자산 상세의 "관리 책임 이관 요청" 상자에서 받는 사람(같은 계정)이 확인해야 맡는다 — 등록 칸에서 골라도 확인을 건너뛰지 않는다.
 * - 자산 목록의 "관리 책임자" 열 — 맡은 사람 이름(임직원 상세 링크), 없으면 "없음", 대기면 그 아래 "이관 대기 — {이름}".
 * - 상세 머리 줄 "사용자 {이름} · 관리 책임자 {이름}".
 * - 최고 관리자가 아닌 사람이 값을 실어 보내는 경우는 다른 계정이 필요해 DB 테스트가 본다(`manager.db.test.ts`).
 */
const blank = { serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function rowOf(page: Page, name: string) {
  return page.locator('.assets__table tbody tr').filter({ hasText: name })
}

test('등록 칸에서 관리 책임자를 고르면 이관 대기 — 상세에서 받는 사람이 확인하면 맡고, 목록 열 · 머리 줄이 따라온다 (R-53)', async ({ page }) => {
  const errors = watchErrors(page)
  const me = await ensureAdminPerson(page)
  const tag = uniqueTag(6)
  const name = `E2E 관리 책임 등록 ${tag}`

  await page.goto('/ko/assets/new')
  // 검색형 한 사람 칸(13-362) — 처음 값은 "나중에 지정", 도움말은 칸에 이어진 설명이다
  const pick = page.locator('#manager')
  await expect(pick).toHaveText('나중에 지정')
  await expect(pick).toHaveAccessibleDescription('선택한 사람이 자산 상세에서 이관을 확인해야 맡습니다.')
  await page.getByLabel('이름', { exact: true }).fill(name)
  await pickPerson(page, pick, me)
  await page.getByRole('button', { name: '저장' }).click()
  // 분류 없이 저장 — 한 번 확인한다(13-396 ③ · 리뷰 R-344)
  await page.getByRole('button', { name: '분류 없이 등록' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  const detailUrl = page.url()

  // 상세 — 아직 맡지 않았다. 요약 카드에 사용자 "—" · 관리 책임자 "없음" · "이관 대기 — {나}"(인포그래픽형, 리뷰 R-153)
  const head = page.getByRole('region', { name: '관리 책임자', exact: true }).locator('.mgr-head')
  await expect(page.getByRole('region', { name: '사용자', exact: true })).toContainText('—')
  await expect(head.locator('.mgr-head__big')).toHaveText('없음')
  await expect(head.locator('.tag--pending')).toHaveText(`이관 대기 — ${me}`)

  // 목록 열 — 없음과 이관 대기
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`/ko/assets?q=${encodeURIComponent(name)}`)
  await expect(page.getByRole('columnheader', { name: '관리 책임자' })).toBeVisible()
  // 열이 하나 늘어도 넓은 화면에서 마지막 열까지 옆으로 밀지 않고 보이고, 머리 칸이 세로로 접히지 않는다(열 폭 합 100%)
  const scroll = page.locator('.assets__scroll')
  expect(await scroll.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true)
  const last = page.getByRole('columnheader', { name: '무상 수리 만료' })
  await expect(last).toBeInViewport()
  expect((await last.boundingBox())!.height).toBeLessThan(40)
  const cell = (await rowOf(page, name)).locator('td.assets__manager')
  await expect(cell).toContainText('없음')
  await expect(cell.locator('.assets__pending')).toHaveText(`이관 대기 — ${me}`)

  // 받는 사람(같은 계정)이 상세에서 이관 확인 → 맡는다
  await page.goto(detailUrl)
  await page.getByRole('button', { name: '이관 확인' }).click()
  await expect(head.locator('.tag--pending')).toHaveCount(0)
  await expect(head.getByRole('link', { name: me })).toBeVisible()

  await page.goto(`/ko/assets?q=${encodeURIComponent(name)}`)
  const after = (await rowOf(page, name)).locator('td.assets__manager')
  await expect(after.getByRole('link', { name: me })).toBeVisible()
  await expect(after.locator('.assets__pending')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('수정 칸 — 지금 값 한 줄, 사람을 고르면 사유 칸이 나타나 필수다. 자산 상세 머리 줄은 "사용자 {이름} · 관리 책임자 …" (R-53)', async ({ page }) => {
  const me = await ensureAdminPerson(page)
  const tag = uniqueTag(6)
  const made = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 관리 책임 수정 ${tag}`, classId: null, attrs: {}, ...blank } })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }

  await page.goto(`/ko/assets/${id}/edit`)
  const pick = page.locator('#manager')
  await expect(pick).toHaveText('변경하지 않음')
  await expect(page.locator('#manager-now')).toHaveText('지금 없음')
  await expect(page.getByLabel('사유 (필수)')).toHaveCount(0)
  await pickPerson(page, pick, me)
  const reason = page.getByLabel('사유 (필수)')
  await expect(reason).toBeVisible()
  // 비워 두면 브라우저가 막는다(필수)
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${id}/edit$`))
  await reason.fill(`장비 담당 ${tag}`)
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${id}$`))
  await expect(page.locator('.mgr-head .tag--pending')).toHaveText(`이관 대기 — ${me}`)

  // 다시 수정 칸 — 대기 중인 사람은 고르기에서 빠지고, 지금 값 줄이 대기를 말한다
  await page.goto(`/ko/assets/${id}/edit`)
  await expect(page.locator('#manager-now')).toHaveText(`지금 없음 · 이관 대기 — ${me}`)
  await pick.click()
  await page.locator('.asset-form__manager input.pick__search').fill(me)
  await expect(page.locator('.asset-form__manager').getByRole('option').filter({ hasText: me })).toHaveCount(0)
  await page.keyboard.press('Escape')

  // 390px — 상세 머리 줄 · 목록이 가로로 밀리지 않는다
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`/ko/assets/${id}`)
  await expect(page.getByRole('region', { name: '사용자', exact: true })).toContainText('—')
  expect(await overflowsX(page)).toBe(false)
  await page.goto('/ko/assets')
  expect(await overflowsX(page)).toBe(false)
})
