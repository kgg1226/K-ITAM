import { expect, test, type Page } from '@playwright/test'
import { ensureAdminPerson, uniqueTag, watchErrors } from './helpers'

/**
 * 검색형 사람 선택 칸(03-decisions 13-362 · 리뷰 R-280 ①) — 자산 목록 사용자 필터.
 *
 * - 화면에 임직원 전원을 싣지 않는다 — 주소가 가리키는 사람만 서버가 읽어 칩으로 보인다.
 * - 대상이 20명을 넘으면 입력 전에는 후보가 없고, 이름 · 조직 이름 일부로 찾으면 최대 20명.
 * - 맞는 사람이 없으면 "결과 없음". ↓ · Enter 로 고르고, 닫을 때 한 번 거른다.
 */
test.use({ deviceScaleFactor: 2 })

async function shot(page: Page, name: string) {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: false })
}

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

test('자산 목록 사용자 필터 — 검색으로 찾고 칩으로 남으며, 고르지 않은 사람은 화면에 실리지 않는다 (R-280)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag()
  const org = await post(page, '/api/directory/orgs', { name: `가람운영팀 ${tag}`, parentId: null })
  const people: { id: string; name: string }[] = []
  for (let i = 0; i < 24; i++) {
    people.push(await post<{ id: string; name: string }>(page, '/api/directory/people', {
      email: `e2e-r280-${tag}-${i}@example.com`, name: `검색${tag}${String(i).padStart(2, '0')}`, orgId: i < 3 ? org.id : null, jobRoleId: null,
    }))
  }

  // 후보 api — 입력 전에는 없음(전체가 20명 넘음), 이름 일부로는 최대 20명, 이메일은 싣지 않는다
  const none = await (await page.request.get('/api/directory/people?pick=assignable')).json()
  expect(none).toEqual({ rows: [], all: false })
  const some = await (await page.request.get(`/api/directory/people?pick=assignable&q=${encodeURIComponent(`검색${tag}`)}`)).json()
  expect(some.rows).toHaveLength(20)
  expect(JSON.stringify(some)).not.toContain('@example.com')
  const byOrg = await (await page.request.get(`/api/directory/people?pick=assignable&q=${encodeURIComponent(`가람운영팀 ${tag}`)}`)).json()
  expect(byOrg.rows.map((p: { name: string }) => p.name)).toEqual(people.slice(0, 3).map((p) => p.name))

  await page.setViewportSize({ width: 1280, height: 1400 })
  await page.goto('/ko/assets')
  const filter = page.getByRole('group', { name: '사용자', exact: true })
  const open = filter.getByRole('button', { name: /^사용자:/ })
  await open.click()
  const search = filter.getByRole('combobox')
  await expect(search).toBeFocused()
  await expect(filter.getByRole('option')).toHaveCount(1) // 입력 전에는 "공용" 하나만
  await search.fill('없는사람이름')
  await expect(filter.getByRole('status')).toHaveText('결과 없음')
  await search.fill(`검색${tag}0`)
  await expect(filter.getByRole('option')).toHaveCount(10)
  await shot(page, 'filter-search-light')
  await search.press('ArrowDown')
  await search.press('Enter')
  await expect(filter.locator('.pick__chip')).toHaveText([`${people[0]!.name}×`])
  await search.press('Escape')
  await expect(page).toHaveURL(new RegExp(`holderId=${people[0]!.id}`))
  await expect(open).toHaveText(people[0]!.name)

  // 고르지 않은 사람 이름은 화면 HTML 에 없다 — 전원을 싣지 않는다(13-329)
  const html = await page.content()
  expect(html).toContain(people[0]!.name)
  expect(html).not.toContain(people[1]!.name)

  // 다시 열면 칩이 남아 있고, × 로 빼고 닫으면 필터가 풀린다
  await open.click()
  await shot(page, 'filter-chip-light')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
  await shot(page, 'filter-chip-dark')
  await filter.getByRole('button', { name: `${people[0]!.name} 선택 해제` }).click()
  await page.locator('h1').click()
  await expect(page).not.toHaveURL(/holderId=/)
  expect(errors).toEqual([])
})

test('자산 상세 할당 — 받는 사람 칸은 검색형이고, 임직원 이름을 화면에 싣지 않는다 (R-280)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag()
  const p = await post<{ id: string; name: string }>(page, '/api/directory/people', { email: `e2e-r280d-${tag}@example.com`, name: `상세${tag}`, orgId: null, jobRoleId: null })
  const other = await post<{ id: string; name: string }>(page, '/api/directory/people', { email: `e2e-r280e-${tag}@example.com`, name: `다른${tag}`, orgId: null, jobRoleId: null })
  const a = await post(page, '/api/lifecycle/assets', { name: `E2E 상세 ${tag}`, classId: null, attrs: {}, serial: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null })
  await page.setViewportSize({ width: 1280, height: 1100 })
  await page.goto(`/ko/assets/${a.id}`)
  expect(await page.content()).not.toContain(other.name)
  await page.locator('.actions__row').getByRole('button', { name: '할당', exact: true }).click()
  const panel = page.locator('.actions__panel')
  await panel.locator('#holder').click()
  await panel.locator('input.pick__search').fill(`상세${tag}`)
  await expect(panel.locator(`[role="option"][data-id="${p.id}"]`)).toBeVisible()
  await shot(page, 'detail-assign-light')
  await panel.locator(`[role="option"][data-id="${p.id}"]`).click()
  await expect(panel.locator('#holder')).toHaveText(p.name)
  await panel.getByRole('button', { name: '할당', exact: true }).click()
  await expect(page.locator('.actions__panel')).toHaveCount(0)
  expect(errors).toEqual([])
})

test('계정 관리 사용자 필터 — 한 사람 칸, 고르면 바로 거른다 (R-280)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag()
  const p = await post<{ id: string; name: string }>(page, '/api/directory/people', { email: `e2e-r280f-${tag}@example.com`, name: `계정${tag}`, orgId: null, jobRoleId: null })
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/accounts?view=all')
  const field = page.locator('#personId')
  await expect(field).toHaveText('전체')
  await field.click()
  await page.locator('input.pick__search').fill(`계정${tag}`)
  await expect(page.locator(`[role="option"][data-id="${p.id}"]`)).toBeVisible()
  await shot(page, 'accounts-filter-light')
  await page.locator('input.pick__search').press('ArrowDown')
  await page.locator('input.pick__search').press('Enter')
  await page.waitForURL((u) => u.searchParams.get('personId') === p.id)
  await expect(page.locator('#personId')).toHaveText(p.name)
  expect(errors).toEqual([])
})

test('공용 계정 등록 — 접근 가능자는 폼 안 여러 사람 칸(13-365), 임직원 전원을 싣지 않는다 (R-280)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag()
  const a = await post<{ id: string; name: string }>(page, '/api/directory/people', { email: `e2e-r280s-${tag}@example.com`, name: `공용${tag}`, orgId: null, jobRoleId: null })
  const b = await post<{ id: string; name: string }>(page, '/api/directory/people', { email: `e2e-r280t-${tag}@example.com`, name: `공용둘${tag}`, orgId: null, jobRoleId: null })
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/accounts/shared')
  // 처음 그린 화면에 임직원 이름이 실리지 않는다 — 후보는 찾을 때 불러온다
  expect(await page.content()).not.toContain(`공용${tag}`)
  await page.getByRole('link', { name: '공용 계정 등록' }).click()
  const field = page.locator('.shared-new .pick--many')
  const search = field.locator('input.pick__search')
  // 닫힌 상태 — 목록 없음, 칸 폭은 위의 책임자 칸과 같다(13-365 ③)
  await expect(field.getByRole('listbox')).toHaveCount(0)
  expect((await search.boundingBox())!.width).toBeCloseTo((await page.locator('.shared-new .pick--one').boundingBox())!.width, 0)
  await search.fill(`공용`)
  await field.locator(`[role="option"][data-id="${a.id}"]`).click()
  // 선택 뒤에도 목록은 열린 채 — 이어서 고른다
  await field.locator(`[role="option"][data-id="${b.id}"]`).click()
  await expect(field.getByRole('listbox')).toBeVisible()
  expect((await field.locator('.pick__pop').boundingBox())!.width).toBeGreaterThanOrEqual(280)
  await shot(page, 'shared-access-light')
  // Esc 로 닫히고 칩은 입력 칸 위에 남는다
  await search.press('Escape')
  await expect(field.getByRole('listbox')).toHaveCount(0)
  await expect(field.locator('.pick__chip')).toHaveText([`${a.name}×`, `${b.name}×`])
  // 입력이 비었을 때 Backspace 는 마지막 칩을 뺀다
  await search.fill('')
  await search.press('Backspace')
  await expect(field.locator('.pick__chip')).toHaveText([`${a.name}×`])
  // 저장 전에는 바뀌지 않는다 — 취소하면 아무 계정도 생기지 않는다
  await page.locator('.shared-new').getByRole('link', { name: '취소' }).click()
  await expect(page.locator('.shared-new')).toHaveCount(0)
  await page.reload()
  await expect(page.locator('.shared-card').filter({ hasText: `공용${tag}` })).toHaveCount(0)
  expect(errors).toEqual([])
})

test('관리 책임자 지정 — 한 사람 칸, 후보는 로그인 계정이 이어진 사람만이고 화면에 임직원 이름을 싣지 않는다 (R-280)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag()
  const me = await ensureAdminPerson(page)
  // 로그인 계정이 없는 사람 — 관리 책임자 후보가 아니다
  await post(page, '/api/directory/people', { email: `e2e-r280m-${tag}@example.com`, name: `계정없음${tag}`, orgId: null, jobRoleId: null })
  const sw = await post(page, '/api/account/software', { name: `E2E 책임자 후보 ${tag}`, vendor: null, type: 'SAAS', note: null })
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto(`/ko/software/${sw.id}`)
  expect(await page.content()).not.toContain(`계정없음${tag}`)
  const head = page.locator('.mgr-head')
  await head.locator('button:has-text("변경")').click()
  await head.locator('.mgr-form .pick__value').click()
  const search = head.locator('input.pick__search')
  await search.fill(`계정없음${tag}`)
  await expect(head.locator('p[role="status"]')).toHaveText('결과 없음')
  await search.fill(me)
  await expect(head.getByRole('option').filter({ hasText: me }).first()).toBeVisible()
  await shot(page, 'manager-pick-light')

  // 자산 등록 — 관리 책임자 칸도 같은 후보, 처음 화면에 이름이 없다
  await page.goto('/ko/assets/new')
  expect(await page.content()).not.toContain(`계정없음${tag}`)
  await expect(page.locator('#manager')).toHaveText('나중에 지정')
  expect(errors).toEqual([])
})
