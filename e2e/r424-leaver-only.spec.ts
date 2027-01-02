import { expect, test, type Page } from '@playwright/test'

/**
 * 리뷰 R-424(03-decisions 13-456 · flows/lifecycle 6 "조직 · 직무 · 분류 · 설치 위치를 삭제할 때" · mockup/confirm-0101 "퇴사자만 남은 조직과 직무").
 * 퇴사자만 남은 조직 · 직무를 삭제하면 공용 확인 창이 열리고, [삭제] 로 지운다. 조직의 퇴사자는 상위 조직으로 이동한다.
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 조직 · 직무만 본다. 지어낸 이름과 example.com 만 쓴다.
 */
const tagOf = () => Math.random().toString(36).slice(2, 8)

async function post(page: Page, url: string, data: unknown) {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBe(201)
  return (await res.json()) as { id: string; version?: number }
}

/** 상위 조직 · 하위 조직 · 직무와, 하위 조직 · 그 직무의 퇴사자 한 명 */
async function setup(page: Page) {
  const t = tagOf()
  const top = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 상위 ${t}` })
  const team = await post(page, '/api/directory/orgs', { parentId: top.id, name: `E2E 퇴사팀 ${t}` })
  // 직무 추가는 본문 없이 201 을 돌려준다 — 목록에서 이름으로 찾는다
  expect((await page.request.post('/api/directory/job-roles', { data: { name: `E2E 퇴사 직무 ${t}`, cia: { c: 1, i: 1, a: 1 } } })).status()).toBe(201)
  const role = ((await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[])
    .find((r) => r.name === `E2E 퇴사 직무 ${t}`)!
  const p = await post(page, '/api/directory/people', { email: `e2e-r424-${t}@example.com`, name: `퇴사 예시 ${t}`, orgId: team.id, jobRoleId: role.id })
  const res = await page.request.patch(`/api/directory/people/${p.id}`, { data: { version: p.version ?? 0, status: 'LEFT', retainUntil: '2999-01-01' } })
  expect(res.status()).toBe(204)
  return { t, top, team, role, person: p }
}

for (const width of [1280, 390]) {
  test(`${width}px — 퇴사자만 남은 조직 · 직무는 확인 창 뒤 삭제된다`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 })
    const { t, team, role, person } = await setup(page)

    // ── 조직 ──
    await page.goto(`/ko/settings/org?org=${team.id}`)
    await page.getByRole('button', { name: `E2E 퇴사팀 ${t} 조직 더 보기` }).click()
    await page.locator('.pop--more:not(.pop--closed)').getByRole('button', { name: '삭제' }).click()
    const orgDialog = page.getByRole('dialog', { name: `'E2E 퇴사팀 ${t}' 조직을 삭제합니까?` })
    await expect(orgDialog).toBeVisible()
    await expect(orgDialog.getByRole('button', { name: '취소' })).toBeFocused()
    await expect(orgDialog).toHaveAccessibleDescription(`퇴사자 1명은 'E2E 상위 ${t}' 조직으로 이동합니다.`)
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/org-confirm-${width}.png` })
    await orgDialog.getByRole('button', { name: '삭제' }).click()
    await expect(page).toHaveURL(/\/ko\/settings\/org$/)
    await expect(page.getByRole('tree', { name: '조직도' }).getByRole('treeitem', { name: new RegExp(`E2E 퇴사팀 ${t}`) })).toHaveCount(0)
    // 퇴사자는 상위 조직으로 이동했다 — 임직원 상세의 조직 칸
    await page.goto(`/ko/people/${person.id}`)
    await expect(page.getByText(`E2E 상위 ${t}`).first()).toBeVisible()

    // ── 직무 ──
    await page.goto(`/ko/settings/job-roles?role=${role.id}`)
    await page.locator('.side-card__actions').getByRole('button', { name: '삭제' }).click()
    const roleDialog = page.getByRole('dialog', { name: `'E2E 퇴사 직무 ${t}' 직무를 삭제합니까?` })
    await expect(roleDialog).toHaveAccessibleDescription('퇴사자 1명의 직무 정보도 삭제됩니다.')
    if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/role-confirm-${width}.png` })
    await roleDialog.getByRole('button', { name: '삭제' }).click()
    // 삭제하면 직무 편집 칸을 닫고 목록으로 간다
    await expect(page).not.toHaveURL(/role=/)
    const roles = await (await page.request.get('/api/directory/job-roles')).json() as { id: string }[]
    expect(roles.some((r) => r.id === role.id)).toBe(false)
  })
}
