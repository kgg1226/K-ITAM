import { expect, test, type Locator, type Page } from '@playwright/test'
import { ensurePeople, pickPerson, uniqueTag } from './helpers'

/**
 * 자산 목록의 행 선택 · 일괄 처리 막대 · 페이지 이동(03-decisions ⑩ S-5 · 13-10 ~ 13-13, step-U U-12c, 시안 Ex02).
 * 막대의 단추는 "할당" · "상태 변경"(폐기 없음, 13-10). 위치 변경은 없고(13-11), 선택 항목 내보내기는 `evidence.spec` 이 본다(13-12, U-12i).
 * 한 쪽 건수는 10 · 25 · 50 · 100 · 250 · 500, 고른 행은 쪽을 넘겨도 남고 거르기를 바꾸면 풀린다(13-13).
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
const act = (page: Page, id: string, data: object) => page.request.post(`/api/lifecycle/assets/${id}/action`, { data })
const listOf = (tag: string, more = '') => `/ko/assets?q=${encodeURIComponent(`E2E 일괄 ${tag}`)}${more}`

test('자산 목록 — 행을 골라 사용자를 한꺼번에 지정하면 건마다 처리하고, 막힌 자산은 이유와 함께 고른 채로 남는다', async ({ page }) => {
  const tag = uniqueTag(6)
  await ensurePeople(page, 2)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; name: string; email?: string }[]
  const first = people.find((p) => p.email === 'e2e-person-1@example.com')!
  const second = people.find((p) => p.email === 'e2e-person-2@example.com')!

  // 넷 중 하나는 미리 다른 사람이 쓰는 중, 하나는 그 사람 것으로 수리 중 — 둘 다 재고가 아니라 지정이 막혀야 한다.
  // 수리 중인 자산에 할당이 통과하면 초기화 없이 다른 사람에게 넘어간다(리뷰 50 에서 막음, core/domain ACTION_FROM)
  const a = await makeAsset(page, `E2E 일괄 ${tag} 가`)
  const b = await makeAsset(page, `E2E 일괄 ${tag} 나`)
  const c = await makeAsset(page, `E2E 일괄 ${tag} 다`)
  const d = await makeAsset(page, `E2E 일괄 ${tag} 라`)
  expect((await act(page, c.id, { action: 'ASSIGN', holderId: second.id })).status()).toBe(204)
  expect((await act(page, d.id, { action: 'ASSIGN', holderId: second.id })).status()).toBe(204)
  expect((await act(page, d.id, { action: 'REPAIR_IN' })).status()).toBe(204)

  await page.goto(listOf(tag))
  const table = page.locator('.assets__table')
  await expect(table.locator('tbody tr')).toHaveCount(4)
  // 고르기 전에는 막대가 없다. 쪽이 하나뿐이라 번호 줄 없이 건수만
  await expect(page.getByRole('region', { name: '선택한 항목 일괄 처리' })).toHaveCount(0)
  await expect(page.locator('.pager__sum')).toHaveText('4건 중 1–4')
  await expect(page.locator('.pager__nav')).toHaveCount(0)

  // ── 머리 체크칸으로 이 쪽 모두 → 막대 "4개 선택" ──
  await page.getByRole('checkbox', { name: '이 페이지의 자산 모두 선택' }).check()
  const bar = page.getByRole('region', { name: '선택한 항목 일괄 처리' })
  await expect(bar).toContainText('4개 선택')

  // ── 할당 — 사람을 고르기 전에는 "할당" 이 막혀 있다 ──
  await bar.getByRole('button', { name: '할당' }).click()
  await expect(bar.getByRole('button', { name: '할당', exact: true })).toBeDisabled()
  await pickPerson(bar, bar.locator('#bulk-holder'), first.name)
  await bar.getByRole('button', { name: '할당', exact: true }).click()

  // ── 건별 결과 — 둘은 지정(자산번호로), 쓰는 중 · 수리 중이던 둘은 이유와 함께 못 함 · 고른 채로 남음 ──
  const doneBox = page.locator('.bulk-result .field-done')
  await expect(doneBox.locator('p')).toHaveText('2대를 할당했습니다.')
  await expect(doneBox.locator('li')).toHaveText([a.assetNo, b.assetNo])
  const failed = page.locator('.bulk-result .field-error')
  await expect(failed).toContainText('2대는 할당하지 못했습니다')
  await expect(failed.locator('li')).toHaveCount(2)
  const whyC = failed.locator('li').filter({ hasText: c.assetNo })
  const whyD = failed.locator('li').filter({ hasText: d.assetNo })
  // 까닭은 화면의 말 — 무엇을 할 수 있는 상태인지 · 지금 상태. 영문 상태 코드가 없다(리뷰 50)
  await expect(whyC).toContainText('재고인 자산만 할당할 수 있습니다. 지금 상태는 사용 중입니다.')
  await expect(whyD).toContainText('재고인 자산만 할당할 수 있습니다. 지금 상태는 수리 중입니다.')
  for (const li of [whyC, whyD]) expect(await reasonOf(li)).not.toMatch(/[A-Z_]{3,}/)
  await expect(bar).toContainText('2개 선택')
  await expect(page.getByRole('checkbox', { name: `${c.assetNo} 선택` })).toBeChecked()
  await expect(page.getByRole('checkbox', { name: `${d.assetNo} 선택` })).toBeChecked()

  // 목록이 새로 그려져 둘은 그 사람 · 사용 중, 하나는 원래 사람 그대로
  const row = (no: string) => table.locator('tbody tr').filter({ hasText: no })
  await expect(row(a.assetNo)).toContainText(first.name)
  await expect(row(a.assetNo)).toContainText('사용 중')
  await expect(row(b.assetNo)).toContainText(first.name)
  await expect(row(c.assetNo)).toContainText(second.name)
  await expect(row(d.assetNo)).toContainText(second.name)
  await expect(row(d.assetNo)).toContainText('수리 중')

  // ── 선택 해제 → 막대가 사라진다 ──
  await bar.getByRole('button', { name: '선택 해제', exact: true }).click()
  await expect(page.getByRole('region', { name: '선택한 항목 일괄 처리' })).toHaveCount(0)

  // ── 넘친 쪽 번호는 마지막 쪽으로 — 빈 쪽을 보이지 않는다 ──
  await page.goto(listOf(tag, '&page=9'))
  await expect(table.locator('tbody tr')).toHaveCount(4)
  await expect(page.locator('.pager__sum')).toHaveText('4건 중 1–4')
})

test('상태 변경 — 섞인 상태에서 그 처리를 할 수 있는 자산만 바뀌고 나머지는 까닭과 함께 남는다 · 폐기는 메뉴에 없다', async ({ page }) => {
  const tag = uniqueTag(6)
  await ensurePeople(page, 1)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const holder = people.find((p) => p.email === 'e2e-person-1@example.com')!
  // 사용 중 둘 · 재고 하나 — "회수 접수" 는 사용 중에서만 된다
  const used1 = await makeAsset(page, `E2E 일괄 ${tag} 가`)
  const stock = await makeAsset(page, `E2E 일괄 ${tag} 나`)
  const used2 = await makeAsset(page, `E2E 일괄 ${tag} 다`)
  for (const x of [used1, used2]) expect((await act(page, x.id, { action: 'ASSIGN', holderId: holder.id })).status()).toBe(204)

  await page.goto(listOf(tag))
  await page.getByRole('checkbox', { name: '이 페이지의 자산 모두 선택' }).check()
  const bar = page.getByRole('region', { name: '선택한 항목 일괄 처리' })
  await bar.getByRole('button', { name: '상태 변경' }).click()

  // ── 메뉴: 회수 접수 · 초기화 완료 · 수리 입고 · 수리 완료 — 폐기 없음(13-10) ──
  const menu = bar.getByLabel('할 처리')
  await expect(menu.locator('option')).toHaveText(['처리를 선택하십시오', '회수 접수', '초기화 완료', '수리 입고', '수리 완료'])
  await expect(menu.locator('option', { hasText: '폐기' })).toHaveCount(0)
  await expect(bar.getByRole('button', { name: '변경' })).toBeDisabled()
  // 수리 완료를 고르면 어디로 돌려보낼지를 더 고른다
  await menu.selectOption({ label: '수리 완료' })
  await expect(bar.getByLabel('어디로 돌려보낼지')).toBeVisible()
  await menu.selectOption({ label: '회수 접수' })
  await expect(bar.getByLabel('어디로 돌려보낼지')).toHaveCount(0)
  await bar.getByRole('button', { name: '변경' }).click()

  // ── 사용 중 둘만 초기화 필요로, 재고 하나는 까닭과 함께 남는다 ──
  const doneBox = page.locator('.bulk-result .field-done')
  await expect(doneBox.locator('p')).toHaveText('회수 접수 — 2대를 처리했습니다.')
  await expect(doneBox.locator('li')).toHaveText([used1.assetNo, used2.assetNo])
  const failed = page.locator('.bulk-result .field-error')
  await expect(failed.locator('p')).toHaveText('1대는 처리하지 못했습니다 — 선택한 채로 남겨 두었습니다.')
  const why = failed.locator('li')
  await expect(why).toHaveCount(1)
  await expect(why).toContainText(stock.assetNo)
  await expect(why).toContainText('사용 중인 자산만 회수 접수할 수 있습니다. 지금 상태는 재고입니다.')
  expect(await reasonOf(why)).not.toMatch(/[A-Z_]{3,}/)
  await expect(bar).toContainText('1개 선택')

  const row = (no: string) => page.locator('.assets__table tbody tr').filter({ hasText: no })
  await expect(row(used1.assetNo)).toContainText('초기화 필요')
  await expect(row(used2.assetNo)).toContainText('초기화 필요')
  await expect(row(stock.assetNo)).toContainText('재고')
})

test('쪽 크기 · 쪽을 넘긴 선택 — 여섯 값, 없는 값은 50, 고른 행은 쪽을 넘겨도 남고 거르기를 바꾸면 풀린다', async ({ page }) => {
  const tag = uniqueTag(6)
  // 12대 — 10건씩이면 두 쪽(10 · 2)
  const made: { id: string; assetNo: string }[] = []
  for (let i = 0; i < 12; i++) made.push(await makeAsset(page, `E2E 일괄 ${tag} ${String(i).padStart(2, '0')}`))
  made.sort((x, y) => x.assetNo.localeCompare(y.assetNo))
  const table = page.locator('.assets__table tbody tr')
  const sizePick = page.getByLabel('페이지당 건수')

  // ── 없는 값(7)은 50 — 한 쪽에 모두, 고르기 칸은 "50건씩" ──
  await page.goto(listOf(tag, '&size=7'))
  await expect(table).toHaveCount(12)
  await expect(sizePick).toHaveValue('50')
  await expect(sizePick.locator('option')).toHaveText(['10건씩', '25건씩', '50건씩', '100건씩', '250건씩', '500건씩'])

  // ── 10건씩을 고르면 주소에 size=10, 두 쪽 ──
  await sizePick.selectOption('10')
  await expect(page).toHaveURL(/size=10/)
  await expect(table).toHaveCount(10)
  await expect(page.locator('.pager__sum')).toHaveText('12건 중 1–10')

  // ── 1쪽에서 둘을 고르고 2쪽으로 — 고른 행이 남는다 ──
  const pick = (no: string) => page.getByRole('checkbox', { name: `${no} 선택` })
  await pick(made[0]!.assetNo).check()
  await pick(made[1]!.assetNo).check()
  const bar = page.getByRole('region', { name: '선택한 항목 일괄 처리' })
  await expect(bar).toContainText('2개 선택')
  await expect(bar).not.toContainText('다른 페이지')
  await page.getByRole('navigation', { name: '페이지 이동' }).getByRole('link', { name: '2페이지' }).click()
  await expect(page).toHaveURL(/page=2/)
  await expect(table).toHaveCount(2)
  await expect(bar).toContainText('2개 선택 · 다른 페이지에서 선택한 2대 포함')
  await pick(made[11]!.assetNo).check()
  await expect(bar).toContainText('3개 선택 · 다른 페이지에서 선택한 2대 포함')
  // 머리 체크칸은 지금 쪽만 — 2쪽의 둘을 모두 골라도 1쪽의 둘은 그대로
  await page.getByRole('checkbox', { name: '이 페이지의 자산 모두 선택' }).check()
  await expect(bar).toContainText('4개 선택 · 다른 페이지에서 선택한 2대 포함')
  await page.getByRole('checkbox', { name: '이 페이지의 자산 모두 선택' }).uncheck()
  await expect(bar).toContainText('2개 선택 · 다른 페이지에서 선택한 2대 포함')
  await pick(made[11]!.assetNo).check()

  // ── 1쪽으로 돌아가면 둘이 여전히 골라져 있다 ──
  await page.getByRole('navigation', { name: '페이지 이동' }).getByRole('link', { name: '1페이지' }).click()
  await expect(pick(made[0]!.assetNo)).toBeChecked()
  await expect(pick(made[1]!.assetNo)).toBeChecked()
  await expect(bar).toContainText('3개 선택 · 다른 페이지에서 선택한 1대 포함')

  // ── 상태 변경(수리 입고) — 다른 페이지 자산도 결과에 자산번호로 보인다 ──
  await bar.getByRole('button', { name: '상태 변경' }).click()
  await bar.getByLabel('할 처리').selectOption({ label: '수리 입고' })
  await bar.getByRole('button', { name: '변경' }).click()
  const doneBox = page.locator('.bulk-result .field-done')
  await expect(doneBox.locator('p')).toHaveText('수리 입고 — 3대를 처리했습니다.')
  await expect(doneBox.locator('li')).toHaveText([made[0]!.assetNo, made[1]!.assetNo, `${made[11]!.assetNo} · 다른 페이지`])
  await expect(bar).toHaveCount(0)

  // ── 다시 골라 두고 거르기(필터 버튼)를 바꾸면 선택이 풀린다 ──
  await pick(made[2]!.assetNo).check()
  await expect(bar).toContainText('1개 선택')
  await page.getByRole('navigation', { name: '운영 상태' }).getByRole('link', { name: /재고/ }).click()
  await expect(page).toHaveURL(/status=IN_STOCK/)
  await expect(page).toHaveURL(/size=10/)
  await expect(table).toHaveCount(9)
  await expect(page.getByRole('region', { name: '선택한 항목 일괄 처리' })).toHaveCount(0)
  await expect(pick(made[2]!.assetNo)).not.toBeChecked()
})
