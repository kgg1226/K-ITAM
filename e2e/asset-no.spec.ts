import { expect, test, type Page } from '@playwright/test'

/**
 * 묶음 B(04-usage-feedback 6 · 7, 03-decisions 6-1) — 자산번호를 바꾸는 두 길을 **화면으로** 본다.
 * 분류 없이 먼저 등록해 GEN 번호를 받은 자산이 출발점이다(2026-11-18 에 실제로 겪은 모양).
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다.
 */

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function makeAsset(page: Page, name: string, classId: string | null) {
  const res = await page.request.post('/api/lifecycle/assets', { data: { name, classId, ...blank } })
  expect(res.status()).toBe(201)
  return (await res.json()).id as string
}

/** 매번 다른 영문 대문자 코드(2~4자). 분류 코드는 트리 전체에서 유일하다. */
function freshCode(): string {
  const n = Date.now() % (26 ** 3)
  return 'Z' + [Math.floor(n / 676) % 26, Math.floor(n / 26) % 26, n % 26].map((d) => String.fromCharCode(65 + d)).join('')
}

test('분류를 바꿀 때 새 번호를 받고, 번호를 직접 고치고, 다른 자산의 번호는 막힌다', async ({ page }) => {
  const tag = String(Date.now()).slice(-6)
  const code = freshCode()
  const cls = await page.request.post('/api/classification/classes', { data: { parentId: null, name: `E2E 번호 ${tag}`, code } })
  expect(cls.status()).toBe(201)
  const classId = (await cls.json()).id as string

  const id = await makeAsset(page, `E2E 번호 자산 ${tag}`, null)
  const otherId = await makeAsset(page, `E2E 번호 다른 자산 ${tag}`, null)
  await page.goto(`/ko/assets/${otherId}`)
  const otherNo = (await page.locator('.asset-page__head h1').innerText()).trim()

  // ── 분류를 바꾸면 "새 자산번호 받기" 가 나타나고 기본은 꺼져 있다 ──
  await page.goto(`/ko/assets/${id}/edit`)
  const no = page.locator('#assetNo')
  const before = (await no.inputValue()).trim()
  expect(before).toMatch(/^GEN-/)
  const reissue = page.getByLabel('새 자산번호 받기')
  await expect(reissue).toHaveCount(0)
  await page.selectOption('#class', classId)
  await expect(reissue).toBeVisible()
  await expect(reissue).not.toBeChecked()

  // 번호를 직접 고치면 "새 번호 받기" 는 끈 채로 막힌다
  await no.fill('E2E-TEMP')
  await expect(reissue).toBeDisabled()
  await no.fill(before)
  await expect(reissue).toBeEnabled()

  await reissue.check()
  await page.click('.asset-form button[type=submit]')
  await page.waitForURL(new RegExp(`/ko/assets/${id}$`))
  const after = (await page.locator('.asset-page__head h1').innerText()).trim()
  expect(after).toMatch(new RegExp(`^${code}-\\d{4}-\\d{4}$`))
  await expect(page.locator('.events__table tbody tr').first()).toContainText('자산번호 변경')

  // ── 다른 자산이 쓰는 번호는 저장하지 않는다 ──
  await page.goto(`/ko/assets/${id}/edit`)
  await page.locator('#assetNo').fill(otherNo)
  await page.click('.asset-form button[type=submit]')
  await expect(page.locator('.asset-form__error')).toContainText('이미 다른 자산')
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${id}/edit$`))

  // ── 직접 고친 번호가 저장되고 이력에 남는다 ──
  const typed = `E2E-LABEL-${tag}`
  await page.locator('#assetNo').fill(typed)
  await page.click('.asset-form button[type=submit]')
  await page.waitForURL(new RegExp(`/ko/assets/${id}$`))
  await expect(page.locator('.asset-page__head h1')).toHaveText(typed)
  await expect(page.locator('.events__table tbody tr').first()).toContainText('자산번호 변경')
})
