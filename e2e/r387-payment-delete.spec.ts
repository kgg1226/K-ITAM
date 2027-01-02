import { expect, test, type Page } from '@playwright/test'
import { watchErrors, uniqueTag } from './helpers'

/**
 * 리뷰 R-387 — 대상 월을 입력한 결제의 삭제(03-decisions 13-429, docs/flows/cost.md "결제 삭제", screens/cost "결제 표").
 *
 * 대상 월을 입력해 저장 → 표에 대상 월 → [삭제] → 확인 창(제목 · 영향 줄) → [취소] · Esc 는 삭제하지 않고 포커스가 [삭제]로 →
 * [삭제] 로 삭제 → 같은 달에 다시 입력. 빈 DB 를 전제하지 않는다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

test('대상 월을 입력한 결제를 확인 창으로 삭제하고 같은 달에 다시 입력할 수 있다', async ({ page }) => {
  const errs = watchErrors(page)
  const tag = uniqueTag(6)
  const sw = await page.request.post('/api/account/software', { data: { name: `E2E 결제 삭제 ${tag}`, vendor: null, type: 'SAAS', note: null } })
  expect(sw.status()).toBe(201)
  const created = await page.request.post('/api/cost/contracts', {
    data: {
      name: `E2E 결제 삭제 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '14400000', currency: 'KRW',
      startDate: '2025-01-01', endDate: '2025-12-31', renewDate: null, autoRenew: false, softwareIds: [(await sw.json()).id],
    },
  })
  expect(created.status()).toBe(201)
  const { id } = await created.json()

  await page.goto(`/ko/contracts/${id}`)
  const block = page.locator('section.contract__block').filter({ has: page.locator('h2', { hasText: '결제' }) })
  const add = async () => {
    await block.locator('h2 button', { hasText: '추가' }).click()
    await block.getByLabel('결제일', { exact: true }).fill('2027/01/01')
    await block.locator('#amountKrw').fill('1200000')
    await block.locator('#period').fill('2025/12')
    await block.locator('button[type=submit]').click()
  }
  await add()
  const rows = block.locator('table.payments tbody tr')
  await expect(rows).toHaveCount(1)
  await expect(block.locator('table.payments thead')).toContainText('대상 월')
  await expect(rows.first().locator('td.payments__period')).toHaveText('2025/12')

  const del = rows.first().getByRole('button', { name: '삭제' })
  const dialog = page.getByRole('dialog', { name: '2027/01/01 결제 ₩1,200,000을 삭제합니까?' })

  // [취소] — 삭제하지 않고 [삭제]로 포커스
  await del.click()
  await expect(dialog).toBeVisible()
  await expect(dialog).toHaveAccessibleDescription('2025/12 월간 비용과의 연결도 해제됩니다. 복원할 수 없습니다.')
  await expect(dialog.getByRole('button', { name: '취소' })).toBeFocused()
  await shot(page, 'after-dialog')
  await dialog.getByRole('button', { name: '취소' }).click()
  await expect(dialog).toBeHidden()
  await expect(del).toBeFocused()
  await expect(rows).toHaveCount(1)

  // Esc — 같다
  await del.click()
  await expect(dialog).toBeVisible()
  await page.keyboard.press('Escape')
  await expect(dialog).toBeHidden()
  await expect(del).toBeFocused()
  await expect(rows).toHaveCount(1)

  // [삭제] — 삭제되고 월간 비용 연결이 풀린다
  await del.click()
  await dialog.getByRole('button', { name: '삭제' }).click()
  await expect(block.locator('.empty')).toBeVisible()
  const accruals = (await (await page.request.get(`/api/cost/accruals?contractId=${id}`)).json()) as { period: string; paymentId: string | null }[]
  expect(accruals.filter((a) => a.paymentId !== null)).toEqual([])

  // 같은 달에 다시 입력
  await add()
  await expect(rows).toHaveCount(1)
  await expect(rows.first().locator('td.payments__period')).toHaveText('2025/12')
  await shot(page, 'after-table')
  expect(errs).toEqual([])
})
