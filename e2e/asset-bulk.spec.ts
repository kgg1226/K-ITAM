import { expect, test, type Locator, type Page } from '@playwright/test'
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

/** 까닭 문장 — "자산번호 — 까닭" 의 뒤쪽. 자산번호에는 영문이 들므로 까닭만 떼어 본다(리뷰 50) */
const reasonOf = async (li: Locator) => ((await li.textContent()) ?? '').split(' — ').slice(1).join(' — ')

test('자산 목록 — 행을 골라 사용자를 한꺼번에 지정하면 건마다 처리하고, 막힌 자산은 이유와 함께 고른 채로 남는다', async ({ page }) => {
  const tag = String(Date.now()).slice(-6)
  await ensurePeople(page, 2)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; name: string; email?: string }[]
  const first = people.find((p) => p.email === 'e2e-person-1@asset-ledger.local')!
  const second = people.find((p) => p.email === 'e2e-person-2@asset-ledger.local')!

  // 넷 중 하나는 미리 다른 사람이 쓰는 중, 하나는 그 사람 것으로 수리 중 — 둘 다 재고가 아니라 지정이 막혀야 한다.
  // 수리 중인 자산에 할당이 통과하면 초기화 없이 다른 사람에게 넘어간다(리뷰 50 에서 막음, core/domain ACTION_FROM)
  const a = await makeAsset(page, `E2E 일괄 ${tag} 가`)
  const b = await makeAsset(page, `E2E 일괄 ${tag} 나`)
  const c = await makeAsset(page, `E2E 일괄 ${tag} 다`)
  const d = await makeAsset(page, `E2E 일괄 ${tag} 라`)
  const act = (id: string, data: object) => page.request.post(`/api/lifecycle/assets/${id}/action`, { data })
  expect((await act(c.id, { action: 'ASSIGN', holderId: second.id })).status()).toBe(204)
  expect((await act(d.id, { action: 'ASSIGN', holderId: second.id })).status()).toBe(204)
  expect((await act(d.id, { action: 'REPAIR_IN' })).status()).toBe(204)

  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 일괄 ${tag}`)}`)
  const table = page.locator('.assets__table')
  await expect(table.locator('tbody tr')).toHaveCount(4)
  // 고르기 전에는 막대가 없다. 쪽이 하나뿐이라 번호 줄 없이 건수만
  await expect(page.getByRole('region', { name: '고른 항목 일괄 처리' })).toHaveCount(0)
  await expect(page.locator('.pager__sum')).toHaveText('4건 중 1–4')
  await expect(page.locator('.pager__nav')).toHaveCount(0)

  // ── 머리 체크칸으로 이 쪽 모두 → 막대 "4개 선택" ──
  await page.getByRole('checkbox', { name: '이 쪽의 자산 모두 고르기' }).check()
  const bar = page.getByRole('region', { name: '고른 항목 일괄 처리' })
  await expect(bar).toContainText('4개 선택')

  // ── 사용자 지정 — 사람을 고르기 전에는 "지정" 이 막혀 있다 ──
  await bar.getByRole('button', { name: '사용자 지정' }).click()
  await expect(bar.getByRole('button', { name: '지정', exact: true })).toBeDisabled()
  await bar.getByLabel('지정할 사용자').selectOption(first.id)
  await bar.getByRole('button', { name: '지정', exact: true }).click()

  // ── 건별 결과 — 둘은 지정, 쓰는 중 · 수리 중이던 둘은 이유와 함께 못 함 · 고른 채로 남음 ──
  await expect(page.locator('.bulk-result .field-done')).toHaveText('2대를 지정했습니다.')
  const failed = page.locator('.bulk-result .field-error')
  await expect(failed).toContainText('2대는 지정하지 못했습니다')
  await expect(failed.locator('li')).toHaveCount(2)
  const whyC = failed.locator('li').filter({ hasText: c.assetNo })
  const whyD = failed.locator('li').filter({ hasText: d.assetNo })
  // 까닭은 화면의 말 — 무엇을 할 수 있는 상태인지 · 지금 상태. 영문 상태 코드가 없다(리뷰 50)
  await expect(whyC).toContainText('재고인 자산만 할당할 수 있습니다. 지금 상태는 사용 중입니다.')
  await expect(whyD).toContainText('재고인 자산만 할당할 수 있습니다. 지금 상태는 수리 중입니다.')
  for (const li of [whyC, whyD]) expect(await reasonOf(li)).not.toMatch(/[A-Z_]{3,}/)
  await expect(bar).toContainText('2개 선택')
  await expect(page.getByRole('checkbox', { name: `${c.assetNo} 고르기` })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: `${d.assetNo} 고르기` })).toBeChecked()

  // 목록이 새로 그려져 둘은 그 사람 · 사용 중, 하나는 원래 사람 그대로
  const row = (no: string) => table.locator('tbody tr').filter({ hasText: no })
  await expect(row(a.assetNo)).toContainText(first.name)
  await expect(row(a.assetNo)).toContainText('사용 중')
  await expect(row(b.assetNo)).toContainText(first.name)
  await expect(row(c.assetNo)).toContainText(second.name)
  await expect(row(d.assetNo)).toContainText(second.name)
  await expect(row(d.assetNo)).toContainText('수리 중')

  // ── 선택 해제 → 막대가 사라진다 ──
  await bar.getByRole('button', { name: '선택 해제' }).click()
  await expect(page.getByRole('region', { name: '고른 항목 일괄 처리' })).toHaveCount(0)

  // ── 넘친 쪽 번호는 마지막 쪽으로 — 빈 쪽을 보이지 않는다 ──
  await page.goto(`/ko/assets?q=${encodeURIComponent(`E2E 일괄 ${tag}`)}&page=9`)
  await expect(table.locator('tbody tr')).toHaveCount(4)
  await expect(page.locator('.pager__sum')).toHaveText('4건 중 1–4')
})
