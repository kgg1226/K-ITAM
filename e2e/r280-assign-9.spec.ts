import { expect, test, type Page } from '@playwright/test'
import { releaseAccountsOf, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-280 ⑤(03-decisions 13-367 ⑤) — 계정 할당 구획의 사람 칸은 검색형 여러 사람 칸(13-365 꼴)이다.
 * 칸 위 한 줄: 직무 선택 칸 + "직무로 선택" · "전체 선택"(검색어가 있을 때만 "검색 결과 n명 추가") · "전체 해제" · 오른쪽 끝 "n명 선택".
 * 칩이 10개를 넘으면 "외 n명" 이 펼침 토글이다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r280/).
 */
const SW = '0 E2E 할당 구획'

async function roleOf(page: Page, n: number) {
  const tag = uniqueTag(6)
  const role = `할당 직무 ${tag}`
  expect((await page.request.post('/api/directory/job-roles', { data: { name: role, cia: { c: 1, i: 1, a: 1 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id
  const people: { id: string; name: string }[] = []
  for (let i = 1; i <= n; i++) {
    const r = await page.request.post('/api/directory/people', {
      data: { email: `assign9-${tag}-${i}@example.com`, name: `할당원 ${tag}-${String(i).padStart(2, '0')}`, orgId: null, jobRoleId },
    })
    expect(r.status(), await r.text()).toBe(201)
    people.push((await r.json()) as { id: string; name: string })
  }
  return { tag, role, people }
}

async function softwareDetail(page: Page) {
  await page.goto(`/ko/software?view=table&q=${encodeURIComponent(SW)}`)
  const row = page.locator('.software__table tbody tr').filter({ hasText: SW })
  if ((await row.count()) === 0) {
    await page.click('.page-head a:has-text("소프트웨어 등록")')
    await page.fill('#sw-name', SW)
    await page.click('.inline-form button:has-text("저장")')
  }
  await row.locator('.software__open').click()
  await page.locator('#assign-panel .software__panel-detail').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()
  await releaseAccountsOf(page, detail.split('/').pop()!)
  return detail
}

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOT_DIR) return
  await page.screenshot({ path: `${process.env.SHOT_DIR}/assign-${name}.png` })
}

test('계정 할당 구획 — 검색형 칸 · 직무로 선택은 칩으로 · 전체 선택은 검색 결과만 · 외 n명 펼침(13-367 ⑤)', async ({ page }) => {
  const errors = watchErrors(page)
  const { tag, role, people } = await roleOf(page, 12)
  const detail = await softwareDetail(page)
  await page.setViewportSize({ width: 1280, height: 900 })

  for (const theme of ['light', 'dark'] as const) {
    await page.goto(`${detail}?do=assign`)
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const form = page.locator('form.assign')
    const field = form.locator('fieldset .pick--many')
    const search = field.locator('input.pick__search')
    const count = form.locator('.assign__count')
    // 재직자 전원을 체크 목록으로 그리지 않는다
    await expect(form.locator('fieldset input[type=checkbox]')).toHaveCount(0)
    await expect(count).toHaveText('0명 선택')
    // 검색어 없이 펼쳐도 "전체 선택" 은 쓸 수 없다
    await search.click()
    await expect(form.getByRole('button', { name: '전체 선택' })).toBeDisabled()
    await search.fill(`할당원 ${tag}-0`)
    await expect(field.getByRole('listbox').getByRole('option')).toHaveCount(9)
    await expect(form.getByRole('button', { name: '검색 결과 9명 추가' })).toBeEnabled()
    await shot(page, `search-${theme}`)
    await form.getByRole('button', { name: '검색 결과 9명 추가' }).click()
    await expect(count).toHaveText('9명 선택')
    // 이미 고른 사람은 다시 세지 않는다
    await expect(form.getByRole('button', { name: '검색 결과 0명 추가' })).toBeDisabled()
    await search.press('Escape')
    await form.getByRole('button', { name: '전체 해제' }).click()
    await expect(count).toHaveText('0명 선택')

    // 직무로 선택 — 그 직무의 재직자 12명이 칩으로, 10개를 넘으면 "외 2명" 이 펼침 토글
    await form.getByLabel('직무로 선택').selectOption({ label: `${role} (재직 12명)` })
    await form.getByRole('button', { name: '직무로 선택', exact: true }).click()
    await expect(count).toHaveText('12명 선택')
    const chips = field.locator('.pick__chip')
    await expect(chips).toHaveCount(10)
    const more = field.getByRole('button', { name: /외 2명/ })
    await expect(more).toHaveAttribute('aria-expanded', 'false')
    await shot(page, `role-${theme}`)
    await more.click()
    await expect(more).toHaveAttribute('aria-expanded', 'true')
    await expect(chips).toHaveCount(12)
    await shot(page, `unfold-${theme}`)
    await more.click()
    await expect(chips).toHaveCount(10)
  }

  // 할당 — 칩의 사람마다 한 건씩 들어간다
  const form = page.locator('form.assign')
  await form.getByRole('button', { name: '계정 할당' }).click()
  await expect(form.locator('.field-done')).toHaveText('12명에게 할당했습니다.')
  await page.goto(detail)
  for (const p of people.slice(0, 2)) await expect(page.locator('table.accounts tbody tr').filter({ hasText: p.name })).toHaveCount(1)

  // 좁은 화면(390) — 한 줄이 접혀도 칸 밖으로 넘지 않는다
  await releaseAccountsOf(page, detail.split('/').pop()!)
  await page.setViewportSize({ width: 390, height: 844 })
  await page.goto(`${detail}?do=assign`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const narrow = page.locator('form.assign')
  await narrow.getByLabel('직무로 선택').selectOption({ label: `${role} (재직 12명)` })
  await narrow.getByRole('button', { name: '직무로 선택', exact: true }).click()
  await expect(narrow.locator('.assign__count')).toHaveText('12명 선택')
  const box = (await narrow.boundingBox())!
  const tools = (await narrow.locator('.assign__tools').boundingBox())!
  expect(tools.x + tools.width).toBeLessThanOrEqual(box.x + box.width + 1)
  await shot(page, 'narrow-390')
  await releaseAccountsOf(page, detail.split('/').pop()!)
  expect(errors).toEqual([])
})
