import { expect, test, type Page } from '@playwright/test'
import { ensurePeople } from './helpers'

/**
 * 자산 목록의 행 선택 · 일괄 처리 막대 · 쪽 이동(03-decisions ⑩ S-5, step-U U-12c, 시안 Ex02).
 * 막대의 단추는 지금 "사용자 지정" 하나다 — 상태 변경 · 위치 변경 · 선택 항목 내보내기는 05-questions U12-6 ~ U12-8 의 답을 기다린다.
 * 빈 DB 를 전제하지 않는다 — 검색어로 자기가 만든 자산만 걸러 본다.
 */

const blank = {
  serial: null, attrs: {}, model: null, osProduct: null, osRelease: null,
  osEdition: null, warrantyUntil: null, eolUntil: null,
}

async function makeAsset(page: Page, name: string): Promise<{ id: string; assetNo: string }> {
  const res = await page.request.post('/api/lifecycle/assets', { data: { name, classId: null, ...blank } })
  expect(res.status()).toBe(201)
  const { id } = (await res.json()) as { id: string }
  const one = (await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }
  return { id, assetNo: one.assetNo }
}

test('자산 목록 — 행을 골라 사용자를 한꺼번에 지정하면 건마다 처리하고, 막힌 자산은 이유와 함께 고른 채로 남는다', async ({ page }) => {
  const tag = String(Date.now()).slice(-6)
  await ensurePeople(page, 2)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; name: string; email?: string }[]
  const first = people.find((p) => p.email === 'e2e-person-1@asset-ledger.local')!
  const second = people.find((p) => p.email === 'e2e-person-2@asset-ledger.local')!

  // 셋 중 하나는 미리 다른 사람이 쓰는 중 — 재고가 아니라 지정이 막혀야 한다
  const a = await makeAsset(page, `E2E 일괄 ${tag} 가`)
  const b = await makeAsset(page, `E2E 일괄 ${tag} 나`)
  const c = await makeAsset(page, `E2E 일괄 ${tag} 다`)
  const used = await page.request.post(`/api/lifecycle/assets/${c.id}/action`, { data: { action: 'ASSIGN', holderId: second.id } })
  expect(used.status()).toBe(204)

  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 일괄 ${tag}`)}`)
  const table = page.locator('.assets__table')
  await expect(table.locator('tbody tr')).toHaveCount(3)
  // 고르기 전에는 막대가 없다. 쪽이 하나뿐이라 번호 줄 없이 건수만
  await expect(page.getByRole('region', { name: '고른 항목 일괄 처리' })).toHaveCount(0)
  await expect(page.locator('.pager__sum')).toHaveText('3건 중 1–3')
  await expect(page.locator('.pager__nav')).toHaveCount(0)

  // ── 머리 체크칸으로 이 쪽 모두 → 막대 "3개 선택" ──
  await page.getByRole('checkbox', { name: '이 쪽의 자산 모두 고르기' }).check()
  const bar = page.getByRole('region', { name: '고른 항목 일괄 처리' })
  await expect(bar).toContainText('3개 선택')

  // ── 사용자 지정 — 사람을 고르기 전에는 "지정" 이 막혀 있다 ──
  await bar.getByRole('button', { name: '사용자 지정' }).click()
  await expect(bar.getByRole('button', { name: '지정', exact: true })).toBeDisabled()
  await bar.getByLabel('지정할 사용자').selectOption(first.id)
  await bar.getByRole('button', { name: '지정', exact: true }).click()

  // ── 건별 결과 — 둘은 지정, 쓰는 중이던 하나는 이유와 함께 못 함 · 고른 채로 남음 ──
  await expect(page.locator('.bulk-result .field-done')).toHaveText('2대를 지정했습니다.')
  const failed = page.locator('.bulk-result .field-error')
  await expect(failed).toContainText('1대는 지정하지 못했습니다')
  await expect(failed.locator('li')).toHaveCount(1)
  await expect(failed.locator('li')).toContainText(c.assetNo)
  await expect(bar).toContainText('1개 선택')
  await expect(page.getByRole('checkbox', { name: `${c.assetNo} 고르기` })).toBeChecked()

  // 목록이 새로 그려져 둘은 그 사람 · 사용 중, 하나는 원래 사람 그대로
  const row = (no: string) => table.locator('tbody tr').filter({ hasText: no })
  await expect(row(a.assetNo)).toContainText(first.name)
  await expect(row(a.assetNo)).toContainText('사용 중')
  await expect(row(b.assetNo)).toContainText(first.name)
  await expect(row(c.assetNo)).toContainText(second.name)

  // ── 선택 해제 → 막대가 사라진다 ──
  await bar.getByRole('button', { name: '선택 해제' }).click()
  await expect(page.getByRole('region', { name: '고른 항목 일괄 처리' })).toHaveCount(0)

  // ── 넘친 쪽 번호는 마지막 쪽으로 — 빈 쪽을 보이지 않는다 ──
  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 일괄 ${tag}`)}&page=9`)
  await expect(table.locator('tbody tr')).toHaveCount(3)
  await expect(page.locator('.pager__sum')).toHaveText('3건 중 1–3')
})
