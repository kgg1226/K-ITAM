import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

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
