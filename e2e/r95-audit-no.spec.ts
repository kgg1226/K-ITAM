import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { gotoAuditRow, overflowsX, settleAudit, watchErrors } from './helpers'

/**
 * 리뷰 R-95(03-decisions 13-180, 03-flows 9 "자산번호로 확인") — 실사 화면 목록 위의 "자산번호" 칸.
 *
 * 번호를 치고 Enter 하면 그 줄이 확인으로 바뀌고, 칸 아래 한 줄에 결과가 적히며, 칸은 비고 초점이 남는다. 같은 번호를 다시 치면
 * "이미 확인함", 없는 번호는 "대상이 아닙니다". 390px 에서 칸 · 결과가 가로로 넘치지 않는다.
 *
 * 열린 회차가 있으면 닫고 이 테스트의 회차를 연다(r80-four 와 같은 길 — 열린 회차는 하나뿐이다). 닫기 전에 `settleAudit` 로 항목을
 * 모두 확인해 미확인을 남기지 않는다(리뷰 R-107 나). 자산 이름은 지어낸 것이다(03-decisions 13-150).
 */
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

async function assetNoOf(page: Page, id: string): Promise<string> {
  return ((await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }).assetNo
}

async function closeOpenRound(page: Page) {
  await page.goto('/ko/audit')
  if (await page.locator('.audit__controls').count()) {
    await page.click('.audit__controls button')
    await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })
  }
}

test('실사 — 자산번호를 치고 Enter 하면 그 줄이 확인으로 바뀐다 (R-95)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')
  const a = await post(page, '/api/lifecycle/assets', { name: `E2E 실사 번호 ${tag}`, classId: null, ...blank })
  const assetNo = await assetNoOf(page, a.id)

  await settleAudit(page)
  page.on('dialog', (d) => d.accept())
  await closeOpenRound(page)
  // 열린 회차가 없으면 칸이 없다
  await expect(page.getByLabel('자산번호', { exact: true })).toHaveCount(0)

  const round = `E2E R-95 실사 ${tag}`
  await page.fill('.audit__open input', round)
  await page.click('.audit__open button[type=submit]')
  await gotoAuditRow(page, assetNo)
  const row = page.getByRole('region', { name: round }).locator('tbody tr').filter({ hasText: assetNo })
  await expect(row).toHaveCount(1, { timeout: 15_000 })
  await expect(row.getByRole('button', { name: '확인' })).toBeVisible()

  const field = page.getByLabel('자산번호', { exact: true })
  await expect(field).toHaveAttribute('inputmode', 'text')
  await expect(field).toHaveAttribute('enterkeyhint', 'done')
  await expect(field).toHaveAttribute('autocomplete', 'off')
  const result = page.locator('#audit-asset-no-result')
  await expect(result).toHaveAttribute('aria-live', 'polite')

  // ── 소문자 · 앞뒤 공백으로 쳐도 확인된다 ──
  await field.click()
  await field.pressSequentially(`  ${assetNo.toLowerCase()} `)
  await field.press('Enter')
  await expect(result).toContainText(`✔ ${assetNo} E2E 실사 번호 ${tag} · 확인함`)
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()
  await expect(row.getByRole('button', { name: '확인' })).toHaveCount(0)
  await expect(row).toContainText('확인함')
  // 줄의 '확인함' 은 서버 새로 고침 뒤에 그려진다 — 그 뒤에도 칸이 다시 마운트되지 않아 초점이 남는다(R-380)
  await expect(field).toBeFocused()

  // ── 390px — 칸과 결과가 화면 안 ──
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await overflowsX(page)).toBe(false)
  const box = (await page.locator('.audit__by-no').boundingBox())!
  expect(box.x + box.width).toBeLessThanOrEqual(390)
  await page.locator('.audit__by-no').screenshot({ path: process.env.SHOT_DIR ? `${process.env.SHOT_DIR}/r95-checked-390.png` : undefined })

  // ── 다시 치면 "이미 확인함" ──
  await field.fill(assetNo)
  await field.press('Enter')
  await expect(result).toHaveText(`${assetNo} E2E 실사 번호 ${tag} · 이미 확인함`)
  await expect(field).toHaveValue('')
  await expect(field).toBeFocused()

  // ── 없는 번호는 대상 아님 ──
  await field.fill(`NOPE-${tag}`)
  await field.press('Enter')
  await expect(result).toHaveText(`NOPE-${tag} · 이 회차의 대상이 아닙니다`)
  await expect(field).toBeFocused()
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r95-not-target-390.png` })

  // ── 이 테스트의 회차를 닫는다 — 미확인을 남기지 않는다(리뷰 R-107 나) ──
  await settleAudit(page)
  await closeOpenRound(page)
  expect(errors).toEqual([])
})
