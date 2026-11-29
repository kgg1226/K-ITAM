import { expect, test, type Page } from '@playwright/test'

/**
 * 묶음 D(04-usage-feedback 14 · 16 · 17) — 여러 건을 한 번에. 할당·해제는 account 한 곳이고
 * 소프트웨어 현황·상세와 계정 관리가 그 묶음을 함께 쓴다(03-flows 10 "여러 건을 한 번에").
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 실제 개인정보를 쓰지 않는다.
 */

/** 직무 하나와 그 재직자 둘, 같은 직무의 휴직자 하나를 api 로 만든다. 화면 검사는 그 뒤다. */
async function roleWithPeople(page: Page) {
  const tag = `${Date.now()}`.slice(-7)
  const role = `E2E 직무 ${tag}`
  expect((await page.request.post('/api/directory/job-roles', {
    data: { name: role, cia: { c: 1, i: 1, a: 1 } },
  })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const jobRoleId = roles.find((r) => r.name === role)!.id

  const make = async (n: number) => {
    const res = await page.request.post('/api/directory/people', {
      data: { email: `e2e-role-${tag}-${n}@asset-ledger.local`, name: `직무원 ${tag}-${n}`, orgId: null, jobRoleId },
    })
    expect(res.status()).toBe(201)
    return (await res.json()) as { id: string; name: string; version: number }
  }
  const a = await make(1)
  const b = await make(2)
  const away = await make(3)
  expect((await page.request.patch(`/api/directory/people/${away.id}`, {
    data: { version: away.version, status: 'ON_LEAVE' },
  })).status()).toBe(204)
  return { tag, role, a, b, away }
}

async function softwareWithPlan(page: Page, name: string, plan: string) {
  await page.goto('/ko/software')
  await page.click('.page-head a:has-text("소프트웨어 등록")')
  await page.fill('#sw-name', name)
  await page.click('.inline-form button:has-text("저장")')
  await page.locator('.software__table tbody tr').filter({ hasText: name }).locator('.software__name a').click()
  await page.waitForURL(/\/ko\/software\/[0-9a-f-]{36}$/)
  const detail = page.url()
  // 플랜 묶음은 개요 탭(03-decisions 13-34 — 처음 열면 계정 탭)
  await page.goto(`${detail}?tab=overview`)
  await page.click('.costs__block:has-text("플랜") button:has-text("추가")')
  await page.fill('#plan-name', plan)
  await page.click('.inline-form button:has-text("저장")')
  await expect(page.locator('.plans__row').filter({ hasText: plan })).toHaveCount(1)
  return detail
}

test('목록에서 직무로 할당하고(14 · 17), 상세에서 직무로 해제한다(17)', async ({ page }) => {
  const { tag, role, a, b, away } = await roleWithPeople(page)
  const sw = `E2E 여러 건 ${tag}`
  const detail = await softwareWithPlan(page, sw, '플랜 가')

  // ── 목록의 우측 할당 영역(S-7) — 행의 "할당" 으로 열고, 상세와 같은 묶음이다 ──
  await page.goto('/ko/software')
  const row = page.locator('.software__table tbody tr').filter({ hasText: sw })
  const panel = page.locator('#assign-panel')
  await expect(panel).toContainText('"할당" 을 누르면')
  await row.getByRole('link', { name: '할당' }).click()
  await page.waitForURL(/assign=/)
  await expect(panel.locator('h2')).toHaveText(`${sw} — 할당`)
  await expect(row).toHaveClass(/is-current/)
  const form = panel.locator('form.assign')
  await form.getByLabel('직무로 고르기').selectOption({ label: `${role} (재직 2명)` })
  await form.getByRole('button', { name: '고르기' }).click()
  // 재직자 둘만 체크된다 — 휴직자는 직무로 들어오지 않는다
  await expect(form.locator('.assign__count')).toHaveText('2건 선택됨')
  await expect(form.getByLabel(a.name, { exact: true })).toBeChecked()
  await expect(form.getByLabel(b.name, { exact: true })).toBeChecked()
  await expect(form.getByLabel(away.name, { exact: true })).not.toBeChecked()
  // 직무로 들어오지 않는 사람 수를 적는다
  await expect(form.locator('.role-pick__outside')).toContainText('휴직')
  await form.getByLabel('플랜', { exact: true }).selectOption({ label: '플랜 가' })
  await form.getByRole('button', { name: '계정 할당' }).click()
  await expect(form.locator('.field-done')).toHaveText('2명에게 붙였습니다.')
  // 다시 누르면 닫힌다(04-ui "펼침 · 팝업") — 영역은 남고 안내 한 줄로 돌아간다
  await row.getByRole('link', { name: '할당' }).click()
  await page.waitForURL((u) => !u.search.includes('assign='))
  await expect(panel.locator('form.assign')).toHaveCount(0)

  // ── 상세의 계정 표 — 직무로 고르면 그 직무 재직자의 이 소프트웨어 계정만 ──
  await page.goto(detail)
  const table = page.locator('table.accounts')
  await expect(table.locator('tbody tr').filter({ hasText: a.name })).toHaveCount(1)
  await expect(table.locator('tbody tr').filter({ hasText: b.name })).toHaveCount(1)
  // 목록에서 해제하지 않는다 — 상세에서 한다
  await page.locator('.role-pick').getByLabel('직무로 고르기').selectOption({ label: `${role} (재직 2명)` })
  await page.locator('.role-pick').getByRole('button', { name: '고르기' }).click()
  await expect(page.locator('.field-done')).toHaveText(`${role} 재직자의 계정 2건을 골랐습니다.`)
  // 일괄 처리 막대 하나(03-decisions ⑩ S-5) — 고른 수와 플랜별 수(13-36)
  const bar = page.getByRole('region', { name: '고른 항목 일괄 처리' })
  await expect(bar).toContainText('2개 선택')
  await expect(bar).toContainText('플랜 가 2')
  await bar.getByRole('button', { name: '선택한 2개 해제' }).click()
  // 계정 탭의 건수가 0 이 된다(탭 줄의 "계정 n")
  await expect(page.getByRole('navigation', { name: '소프트웨어 상세' }).getByRole('link', { name: /^계정\s*0$/ })).toBeVisible()
  await expect(table.locator('tbody tr').filter({ hasText: a.name })).toHaveCount(0)
  await expect(table.locator('tbody tr').filter({ hasText: b.name })).toHaveCount(0)
})

test('계정 관리 — 사람으로 좁히면 소프트웨어 여러 개를 한 번에(16), 소프트웨어로 좁히면 직무로 고른다(17)', async ({ page }) => {
  const { tag, role, a } = await roleWithPeople(page)
  const sw1 = `E2E 사람 기준 ${tag} 하나`
  const sw2 = `E2E 사람 기준 ${tag} 둘`
  await softwareWithPlan(page, sw1, '기본')
  await softwareWithPlan(page, sw2, '기본')

  // 좁히지 않으면 안내만 있고 직무로 고르지 않는다
  await page.goto('/ko/accounts?view=all')
  await expect(page.locator('.accounts__many')).toContainText('소프트웨어나 사람으로 좁히면')
  await expect(page.locator('.role-pick')).toHaveCount(0)

  // ── 사람으로 좁힘 — 소프트웨어 여러 개 할당 ──
  // 고르면 곧바로 거른다 — "적용" 버튼이 없다(03-decisions S-1)
  await page.locator('#personId').selectOption({ label: a.name })
  await page.waitForURL(/personId=/)
  await page.getByRole('button', { name: '소프트웨어 여러 개 할당' }).click()
  const form = page.locator('form.assign--software')
  await expect(form.locator('legend')).toHaveText(`${a.name}에게 할당할 소프트웨어`)
  await form.getByRole('searchbox', { name: '소프트웨어 이름으로 찾기' }).fill(`사람 기준 ${tag}`)
  await form.getByRole('button', { name: '보이는 소프트웨어 전체 선택' }).click()
  await expect(form.locator('.assign__count')).toHaveText('2건 선택됨')
  await expect(form.getByLabel(`${sw1} 플랜`)).toHaveValue(/[0-9a-f-]{36}/)
  await form.getByRole('button', { name: '계정 할당' }).click()
  await expect(form.locator('.field-done')).toHaveText('소프트웨어 2개에 계정을 할당했습니다.')

  const rows = page.locator('table.accounts tbody tr')
  await expect(rows.filter({ hasText: sw1 })).toHaveCount(1)
  await expect(rows.filter({ hasText: sw2 })).toHaveCount(1)
  // 할당한 뒤에는 "계정 있음" 으로 적는다
  await expect(form.locator('li').filter({ hasText: sw1 }).locator('.tag')).toHaveText('계정 있음')
  // 같은 플랜을 또 주면 그 소프트웨어만 막힌다
  await form.getByLabel(sw1, { exact: true }).check()
  await form.getByRole('button', { name: '계정 할당' }).click()
  await expect(form.locator('.field-error')).toContainText(sw1)

  // ── 소프트웨어로 좁힘 — 할당 묶음과 표의 직무로 고르기 ──
  await page.goto('/ko/accounts?view=all')
  // 소프트웨어는 체크 펼침 목록(R-36) — 하나만 고르면 그 소프트웨어로 좁힌 것이다. 목록을 닫을 때 거른다
  const swMenu = page.getByRole('group', { name: '소프트웨어', exact: true })
  await swMenu.locator('summary').click()
  await swMenu.getByLabel(sw1, { exact: true }).check()
  await page.keyboard.press('Escape')
  await page.waitForURL(/softwareId=/)
  await expect(page.locator('.accounts__many').getByRole('button', { name: '계정 할당' })).toBeVisible()
  // 표의 직무로 고르기 — 이 소프트웨어 계정만. 같은 직무의 다른 재직자는 이 소프트웨어 계정이 없다
  const tablePick = page.locator('.role-pick').last()
  await tablePick.getByLabel('직무로 고르기').selectOption({ label: `${role} (재직 2명)` })
  await tablePick.getByRole('button', { name: '고르기' }).click()
  await expect(page.getByRole('region', { name: '고른 항목 일괄 처리' })).toContainText('1개 선택')
})
