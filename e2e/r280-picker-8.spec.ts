import { expect, test, type Page } from '@playwright/test'
import { uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-280 ① 여덟째 묶음(03-decisions 13-367) — 남은 사람 칸 셋.
 * ① 계정 생성의 임직원 칸: 둘째 줄 "조직 · 이메일", 이메일로도 찾고, 계정 있는 사람은 "계정 있음" 태그로 선택할 수 없다.
 * ② 권한 그룹 소속 인원: 폼 안 여러 사람 칸, 후보는 로그인 계정, 이메일로는 찾지 않는다.
 * ③ 조직장 칸은 u12e-org.spec 이 본다. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r280/).
 */
async function person(page: Page, name: string, email: string, orgId: string | null) {
  const r = await page.request.post('/api/directory/people', { data: { name, email, orgId, jobRoleId: null } })
  expect(r.status(), await r.text()).toBe(201)
  return ((await r.json()) as { id: string }).id
}

const shot = async (page: Page, name: string) => {
  if (!process.env.SHOT_DIR) return
  // 펼친 목록이 화면 안에 보이게 — 칸 기준으로 잘라 찍는다
  await page.screenshot({ path: `${process.env.SHOT_DIR}/picker8-${name.replace(/^r280-/, '')}.png` })
}

test('계정 생성 — 같은 이름을 이메일로 찾고, 계정 있는 사람은 선택할 수 없다 · 권한 그룹 인원은 이메일로 찾지 않는다(13-367)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const o = await page.request.post('/api/directory/orgs', { data: { name: `예시 운영팀 ${tag}`, parentId: null } })
  expect(o.ok(), await o.text()).toBe(true)
  const org = (await o.json()) as { id: string }
  const same = `한서윤${tag}`
  const first = await person(page, same, `seoyun.han-${tag}@example.com`, org.id)
  const second = await person(page, same, `seoyun.h2-${tag}@example.com`, org.id)
  // 한 사람은 미리 계정을 만들어 둔다 — 후보에 "계정 있음"
  expect((await page.request.post('/api/admin/accounts', { data: { personId: first } })).ok()).toBe(true)

  await page.setViewportSize({ width: 1280, height: 900 })
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('/ko/admin/users')
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    await page.getByRole('button', { name: '계정 생성' }).click()
    await page.locator('#grant-person').click()
    await page.locator('.admin__grant input.pick__search').fill(same)
    const rows = page.locator('.admin__grant [role="option"]')
    await expect(rows).toHaveCount(2)
    const taken = page.locator(`.admin__grant [role="option"][data-id="${first}"]`)
    await expect(taken.locator('.pick__sub')).toHaveText(`예시 운영팀 ${tag} · seoyun.han-${tag}@example.com`)
    await expect(page.locator(`.admin__grant [role="option"][data-id="${second}"] .pick__sub`)).toHaveText(`예시 운영팀 ${tag} · seoyun.h2-${tag}@example.com`)
    await expect(taken).toHaveAttribute('aria-disabled', 'true')
    await expect(taken.locator('.tag')).toHaveText('계정 있음')
    await shot(page, `r280-grant-${theme}`)
  }
  // 계정 있는 줄은 눌러도 선택되지 않는다
  await page.locator(`.admin__grant [role="option"][data-id="${first}"]`).dispatchEvent('click')
  await expect(page.locator('.admin__grant .pick__pop')).toBeVisible()
  // 이메일 일부로 찾으면 그 사람만 — 선택하면 칸에 이름이 남는다
  await page.locator('.admin__grant input.pick__search').fill(`seoyun.h2-${tag}`)
  await expect(page.locator('.admin__grant [role="option"]')).toHaveCount(1)
  await page.locator(`.admin__grant [role="option"][data-id="${second}"]`).click()
  await expect(page.locator('#grant-person')).toHaveText(same)
  await expect(page.locator('.admin__grant').getByRole('button', { name: '생성', exact: true })).toBeEnabled()

  // ② 권한 그룹 — 소속 인원 후보는 로그인 계정, 이메일로는 찾지 않는다
  for (const theme of ['light', 'dark'] as const) {
    await page.goto('/ko/admin/groups?group=new')
    await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
    const many = page.locator('.admin__line .pick--many')
    const search = many.locator('input.pick__search')
    await search.fill(`seoyun.han-${tag}@`)
    await expect(many.locator('.pick__empty')).toHaveText('결과 없음')
    await search.fill(same)
    // 계정이 없는 둘째 사람은 후보가 아니다
    await expect(many.getByRole('option')).toHaveCount(1)
    await many.getByRole('option').click()
    await expect(many.locator('.pick__chip')).toHaveText([`${same}×`])
    await shot(page, `r280-group-${theme}`)
  }
  expect(errors).toEqual([])
})
