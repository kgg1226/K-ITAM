import { expect, test, type Page } from '@playwright/test'
import { unusedClassCode, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-401 — 금액 · 환율 · 시트 수 칸의 입력 해석(03-decisions 13-440, rulebook/03-service "숫자 입력의 해석", screens/cost 구매가 칸).
 * 화면에 표시되는 형식(쉼표 · 그 칸의 통화 기호 · "원" · 원 단위의 .00)을 그대로 입력해도 같은 값으로 저장하고, 해석할 수 없는 값은
 * 기존 문구로 거절한다. 구매가가 거절되면 오류 문구가 칸에 연결되고 입력한 값과 포커스가 그 칸에 유지된다.
 * 수정 전에는 구매가 `1,200,000.00` 이 ₩120,000,000, `-5000` 이 ₩5,000 으로 저장되고, 계약 금액 `₩3,960,000` · 결제 칸의 쉼표는 거절되고,
 * 시트 상한 `1,000` 은 브라우저 형식 오류였다. 이름은 지어낸 것이다(03-decisions 13-150). 만든 자료는 지우지 않는다(이름에 태그).
 */
const PRICE_ERROR = '구매가는 0 이상의 원 단위 정수로 입력하십시오.'
const blank = { serial: null, classId: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }

async function newAsset(page: Page, name: string): Promise<{ id: string; assetNo: string }> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { ...blank, name } })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  const a = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }
  return { id, assetNo: a.assetNo }
}

async function newSoftware(page: Page, name: string): Promise<string> {
  const res = await page.request.post('/api/account/software', { data: { name, vendor: null, type: 'SAAS', note: null } })
  expect(res.status()).toBe(201)
  return ((await res.json()) as { id: string }).id
}

test('자산 상세 구매가 — 1,200,000.00 은 ₩1,200,000, 1200000.50 · -5000 은 거절되고 값 · 포커스 · 오류 연결이 유지된다', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 1000 })
  const a = await newAsset(page, `E2E 구매가 해석 ${uniqueTag(6)}`)
  await page.goto(`/ko/assets/${a.id}`)
  const box = page.getByRole('region', { name: '구매 정보' })
  await box.getByRole('button', { name: '구매 정보 입력' }).click()
  const price = box.getByLabel('구매가(원)')

  for (const bad of ['1200000.50', '-5000']) {
    await price.fill(bad)
    // 입력 중에는 쉼표만 삭제한다 — 소수점 · 빼기 기호는 남는다
    await expect(price).toHaveValue(bad)
    await box.getByRole('button', { name: '저장' }).click()
    const line = box.locator('.field-error[role=alert]')
    await expect(line).toHaveText(PRICE_ERROR)
    await expect(price).toBeFocused()
    await expect(price).toHaveAttribute('aria-invalid', 'true')
    expect(await price.getAttribute('aria-describedby')).toBe(await line.getAttribute('id'))
    await expect(price).toHaveValue(bad)
    await expect(box.locator('.purchase__none')).toHaveText('—')
    // 값을 수정하면 오류 문구를 삭제한다
    await price.press('End')
    await price.press('Backspace')
    await expect(line).toHaveCount(0)
    await expect(price).not.toHaveAttribute('aria-invalid', 'true')
  }

  await price.fill('1,200,000.00')
  await expect(price).toHaveValue('1200000.00')
  await box.getByRole('button', { name: '저장' }).click()
  await expect(box.locator('.purchase__value')).toHaveText(/₩1,200,000$/)
  expect(errors.filter((e) => !e.includes('400'))).toEqual([])
})

test('자산 등록 구매가 — ₩1,200,000 은 저장되고, -5000 은 오류 줄 · 칸 연결 · 포커스가 유지된다', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 1000 })
  const code = await unusedClassCode(page, 'M')
  const cls = await page.request.post('/api/classification/classes', {
    headers: { origin: 'http://localhost:3000' }, data: { parentId: null, name: `E2E 금액 해석 ${code}`, code },
  })
  expect(cls.status()).toBeLessThan(300)
  const classId = ((await cls.json()) as { id: string }).id

  await page.goto('/ko/assets/new')
  await page.getByLabel('이름', { exact: true }).fill(`E2E 등록 구매가 ${uniqueTag(6)}`)
  await page.getByLabel('분류', { exact: true }).selectOption(classId)
  const price = page.getByLabel('구매가(원)')
  await price.fill('-5000')
  await page.getByRole('button', { name: '저장' }).click()
  const line = page.locator('#asset-form-error')
  await expect(line).toHaveText(PRICE_ERROR)
  await expect(price).toBeFocused()
  await expect(price).toHaveAttribute('aria-invalid', 'true')
  await expect(price).toHaveAttribute('aria-describedby', /asset-form-error/)
  await expect(price).toHaveValue('-5000')
  await expect(page).toHaveURL(/\/ko\/assets\/new/)

  await price.fill('₩1,200,000')
  await expect(line).toHaveCount(0)
  await expect(price).not.toHaveAttribute('aria-invalid', 'true')
  await page.getByRole('button', { name: '저장' }).click()
  await expect(page).toHaveURL(/\/ko\/assets\/[0-9a-f-]{36}$/)
  await expect(page.getByRole('region', { name: '구매 정보' }).locator('.purchase__value')).toHaveText(/₩1,200,000$/)
  expect(errors.filter((e) => !e.includes('400'))).toEqual([])
})

test('계약 금액 · 결제 외화 금액 · 환율 · 원화 금액 — 표시 형식 그대로 저장된다', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const sw = await newSoftware(page, `E2E 금액 해석 ${tag}`)
  const created = await page.request.post('/api/cost/contracts', {
    data: {
      softwareIds: [sw], name: `E2E 금액 해석 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'USD',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false, fxAuto: false, fxRate: '1385', fxSource: 'E2E',
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const { id } = (await created.json()) as { id: string }

  await page.goto(`/ko/contracts/${id}/edit`)
  await page.locator('#amount').fill('$3,960,000.50')
  await page.click('.contract-form button[type=submit]')
  await page.waitForURL(new RegExp(`/ko/contracts/${id}$`))
  const saved = (await (await page.request.get(`/api/cost/contracts/${id}`)).json()) as { amount: string }
  expect(Number(saved.amount)).toBe(3960000.5)

  const block = page.locator('section.contract__block').filter({ has: page.locator('h2', { hasText: '결제' }) })
  await block.locator('h2 button', { hasText: '추가' }).click()
  await block.getByLabel('결제일', { exact: true }).fill('2026/03/02')
  await block.locator('#amountForeign').fill('$1,234.56')
  await block.locator('#payFx').fill('1,385.5')
  await block.locator('#amountKrw').fill('₩1,710,482')
  await block.locator('button[type=submit]').click()
  const row = block.locator('table.payments tbody tr').first()
  await expect(row).toContainText('₩1,710,482')
  await expect(row).toContainText('$1,234.56 × 1,385.5')
  expect(errors).toEqual([])
})

test('계약 금액 — 다른 통화의 기호와 세 자리가 아닌 쉼표는 기존 문구로 거절한다', async ({ page }) => {
  const tag = uniqueTag(6)
  const sw = await newSoftware(page, `E2E 금액 거절 ${tag}`)
  const created = await page.request.post('/api/cost/contracts', {
    data: {
      softwareIds: [sw], name: `E2E 금액 거절 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1000', currency: 'KRW',
      startDate: '2026-01-01', endDate: '2026-12-31', renewDate: null, autoRenew: false,
    },
  })
  expect(created.status(), await created.text()).toBe(201)
  const { id } = (await created.json()) as { id: string }
  for (const bad of ['$3,960,000', '12,00']) {
    await page.goto(`/ko/contracts/${id}/edit`)
    await page.locator('#amount').fill(bad)
    await page.click('.contract-form button[type=submit]')
    await expect(page.locator('.contract-form p.field-error')).toHaveText('금액은 숫자로 입력하십시오.')
    const saved = (await (await page.request.get(`/api/cost/contracts/${id}`)).json()) as { amount: string }
    expect(Number(saved.amount)).toBe(1000)
  }
})

test('소프트웨어 등록 — 시트 상한 1,000 · 시트당 단가 ₩3,960,000 이 저장되고, 해석할 수 없는 시트 수는 무제한으로 저장하지 않는다', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const name = `E2E 시트 해석 ${tag}`
  await page.goto('/ko/software?new=1')
  const form = page.locator('.software__new form')
  await form.getByLabel('이름', { exact: true }).fill(name)
  const plan = form.getByRole('group', { name: '기본 플랜 — 시트 · 단가' })
  await plan.getByLabel('시트 상한').fill('abc')
  await plan.getByLabel('시트당 단가').fill('₩3,960,000')
  // 환산 줄도 같은 해석
  await expect(plan.locator('.plan-form__monthly output b')).toHaveText('₩3,960,000')
  await form.getByRole('button', { name: '저장' }).click()
  await expect(form.locator('p.field-error')).toBeVisible()
  const none = (await (await page.request.get(`/api/account/software?q=${encodeURIComponent(name)}`)).json()) as unknown[]
  expect(none).toHaveLength(0)

  await plan.getByLabel('시트 상한').fill('1,000')
  await form.getByRole('button', { name: '저장' }).click()
  await expect(page.locator('.software__new')).toHaveCount(0)
  const list = (await (await page.request.get(`/api/account/software?q=${encodeURIComponent(name)}`)).json()) as
    { name: string; plans: { isDefault: boolean; seatTotal: number | null; unitPrice: string | null }[] }[]
  const def = list.find((s) => s.name === name)!.plans.find((p) => p.isDefault)!
  expect(def.seatTotal).toBe(1000)
  expect(Number(def.unitPrice)).toBe(3960000)
  expect(errors.filter((e) => !e.includes('400'))).toEqual([])
})

test('구매 정보 CSV — ₩1,200,000 · 1,200,000원 · 1,200,000.00 은 변경, 1200000.50 · 1,2,3 은 오류 행이다', async ({ page }) => {
  const tag = uniqueTag(5)
  const assets = await Promise.all([0, 1, 2, 3, 4].map((i) => newAsset(page, `E2E CSV 금액 ${tag} ${i}`)))
  const values = ['₩1,200,000', '1,200,000원', '1,200,000.00', '1200000.50', '1,2,3']
  const csv = '\u{FEFF}' + [['자산번호', '이름', '구매가', '취득일'], ...assets.map((a, i) => [a.assetNo, '', values[i]!, ''])]
    .map((r) => r.map((c) => `"${c}"`).join(',')).join('\r\n') + '\r\n'
  const file = { name: `money-${tag}.csv`, mimeType: 'text/csv', buffer: Buffer.from(csv) }
  const res = await page.request.post('/api/cost/purchase-import', { headers: { origin: 'http://localhost:3000' }, multipart: { file } })
  expect(res.status()).toBe(200)
  const preview = (await res.json()) as { counts: { updated: number; error: number }; errors: { rowNo: number }[]; fingerprint: string }
  expect(preview.counts).toMatchObject({ updated: 3, error: 2 })
  expect(preview.errors.map((e) => e.rowNo)).toEqual([5, 6])
  const applied = await page.request.post('/api/cost/purchase-import', {
    headers: { origin: 'http://localhost:3000' }, multipart: { file, fingerprint: preview.fingerprint },
  })
  expect(applied.status()).toBe(200)
  for (const a of assets.slice(0, 3)) {
    await page.goto(`/ko/assets/${a.id}`)
    await expect(page.getByRole('region', { name: '구매 정보' }).locator('.purchase__value')).toHaveText(/₩1,200,000$/)
  }
})
