import { expect, test } from '@playwright/test'

/**
 * 폐기 확인과 폐기 목록(03-decisions 13-10 · 03-flows "폐기 확인과 폐기 목록" · 01-structure R-35).
 * 자산 상세의 "폐기" 는 자산번호 · 시리얼을 다시 적고 사유를 적어야 켜지고, 서버도 같은 대조를 한다.
 * 폐기한 자산은 자산 화면의 탭 "폐기" 에 사유와 함께 나온다. 빈 DB 를 전제하지 않는다 — 자기가 만든 자산만 본다.
 */

const blank = { attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

test('폐기 확인 — 자산번호 · 시리얼을 다시 적고 사유를 적어야 폐기되고, 폐기 목록에 사유와 함께 나온다', async ({ page }) => {
  const tag = String(Date.now()).slice(-6)
  const serial = `E2E-DSP-${tag}`
  const made = await page.request.post('/api/lifecycle/assets', { data: { name: `E2E 폐기 ${tag}`, serial, classId: null, ...blank } })
  expect(made.status()).toBe(201)
  const { id } = (await made.json()) as { id: string }
  const { assetNo } = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }

  // ── 화면을 건너 api 를 불러도 서버가 다시 대조한다 ──
  const bad = await page.request.post(`/api/lifecycle/assets/${id}/action`, {
    data: { action: 'DISPOSE', confirmAssetNo: assetNo, confirmSerial: 'WRONG', reason: '시험' },
  })
  expect(bad.status()).toBe(400)
  expect(((await bad.json()) as { message: string }).message).toBe('시리얼이 맞지 않습니다.')

  // ── 상세의 "폐기" — 다시 적기 전에는 단추가 꺼져 있다 ──
  await page.goto(`/ko/assets/${id}`)
  await page.locator('.actions__row').getByRole('button', { name: '폐기' }).click()
  const box = page.getByRole('group', { name: '폐기' })
  const go = box.getByRole('button', { name: '폐기' })
  await expect(box).toContainText('되돌릴 수 없습니다')
  await expect(go).toBeDisabled()
  await box.getByLabel('자산번호 다시 적기').fill('NB-0000-0000')
  await expect(box).toContainText('자산번호가 맞지 않습니다.')
  await expect(go).toBeDisabled()
  // 대소문자 · 앞뒤 빈칸은 따지지 않는다
  await box.getByLabel('자산번호 다시 적기').fill(` ${assetNo.toLowerCase()} `)
  await box.getByLabel('시리얼 다시 적기').fill(serial.toLowerCase())
  await expect(box).toContainText('폐기 사유를 적습니다.')
  await expect(go).toBeDisabled()
  await box.getByLabel('폐기 사유').fill('노후로 수리 불가')
  await expect(go).toBeEnabled()
  await go.click()
  await expect(page.locator('.page-head')).toContainText('폐기')
  await expect(page.locator('.actions__row')).toHaveCount(0)

  // ── 폐기 목록 — 탭 "폐기", 사유 · 확인서 없음 ──
  await page.goto('/ko/assets')
  await page.getByRole('navigation', { name: '화면 묶음' }).getByRole('link', { name: '폐기' }).click()
  await expect(page).toHaveURL(/\/ko\/disposed/)
  const row = page.locator('.disposed__table tbody tr').filter({ hasText: assetNo })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText(`E2E 폐기 ${tag}`)
  await expect(row).toContainText(serial)
  await expect(row).toContainText('노후로 수리 불가')
  await expect(row).toContainText('없음')
  // 맨 위가 방금 폐기한 것 — 최근이 위
  await expect(page.locator('.disposed__table tbody tr').first()).toContainText(assetNo)
  // 자산번호를 누르면 상세
  await row.getByRole('link', { name: assetNo }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/assets/${id}$`))
})
