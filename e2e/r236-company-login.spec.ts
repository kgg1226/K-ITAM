import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, pickPerson, uniqueTag, watchErrors } from './helpers'
import { startMockOidc, type MockOidc } from './fixtures/mock-oidc'

/**
 * 리뷰 R-236 — 회사 계정으로 로그인(03-flows 32, 03-decisions 13-282).
 *
 * - 설정 없음(기본 서버): 로그인 화면이 지금 그대로 — 회사 계정 버튼 · "관리자 로그인" 이 없다.
 * - 설정 있음(`E2E_COMPANY_LOGIN=1`): 서버를 `OIDC_ISSUER=http://127.0.0.1:4636` · `OIDC_CLIENT_ID=k-itam-e2e` ·
 *   `OIDC_CLIENT_SECRET=<아무 값>` · `OIDC_PROVIDER_NAME=예시 회사 계정` 으로 띄우고 돌린다. 가짜 공급자는 이 테스트가 같은 포트로 띄운다.
 *   주 버튼 · 관리자 로그인 펼침 · 명단 밖 거절 한 문장 · 재직 첫 로그인 · 사용자 계정의 마지막 로그인 칸 · 접속 보안 상태 줄.
 *
 * 이름은 지어낸 것, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r236/).
 */
const shot = async (page: Page, name: string, fullPage = false) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage })
}
const ON = process.env.E2E_COMPANY_LOGIN === '1'
const MOCK_PORT = 4636

/** 로그인하지 않은 새 창 */
async function guest(browser: Browser, width = 1280, scheme: 'light' | 'dark' = 'light') {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, viewport: { width, height: 800 }, colorScheme: scheme })
  return { ctx, page: await ctx.newPage() }
}

test('설정 없음 — 로그인 화면은 지금 그대로 (R-236)', async ({ browser }) => {
  test.skip(ON, '회사 계정을 켠 서버에서는 아래 테스트가 본다')
  const { ctx, page } = await guest(browser)
  await page.goto('/ko/login')
  await expect(page.locator('#email')).toBeVisible()
  await expect(page.locator('#password')).toBeVisible()
  await expect(page.getByRole('button', { name: '회사 계정으로 로그인' })).toHaveCount(0)
  await expect(page.getByText('관리자 로그인')).toHaveCount(0)
  await ctx.close()
})

test.describe('회사 계정 로그인 켜짐 (R-236)', () => {
  test.skip(!ON, '회사 계정을 켠 서버에서만 — E2E_COMPANY_LOGIN=1')
  test.describe.configure({ mode: 'serial' })
  let mock: MockOidc
  const tag = uniqueTag(6)
  const active = { sub: `r236-${tag}-a`, email: `r236-${tag}-a@example.com`, name: '한지우' }
  const waiting = { email: `r236-${tag}-w@example.com`, name: '오세린' }
  const outsider = { sub: `r236-${tag}-o`, email: `r236-${tag}-o@example.com`, name: '명단 밖' }

  test.beforeAll(async () => {
    mock = await startMockOidc(MOCK_PORT, 'k-itam-e2e')
  })
  test.afterAll(async () => {
    await mock?.close()
  })

  test('명단 준비 — 재직 두 명(한 명은 계정 생성으로 미리 계정)', async ({ page }) => {
    for (const p of [active, waiting]) {
      const r = await page.request.post('/api/directory/people', { data: { name: p.name, email: p.email, orgId: null, jobRoleId: null } })
      expect(r.ok(), await r.text()).toBe(true)
    }
    // 계정 생성 — 회사 계정이 켜져 있으면 임시 비밀번호 없이 만들고 바로 그 사람의 권한으로 간다
    await page.goto('/ko/admin/users')
    await page.getByRole('button', { name: '계정 생성' }).click()
    await expect(page.locator('.admin__grant .form-help')).toHaveText('임직원의 이메일로 로그인 계정을 만듭니다. 회사 계정으로 첫 로그인할 때 이 계정에 연결됩니다.')
    const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
    const w = people.find((p) => p.email === waiting.email)!
    await pickPerson(page.locator('.admin__grant'), page.locator('#grant-person'), waiting.email, w.id)
    await page.locator('.admin__grant').getByRole('button', { name: '생성', exact: true }).click()
    await page.waitForURL(/\/ko\/admin\/users\?user=/)
    await expect(page.locator('.admin__temp')).toHaveCount(0)
    await expect(page.getByRole('button', { name: '임시 비밀번호 다시 발급' })).toHaveCount(0)
    // 권한 그룹을 미리 배정 — 목록에 "첫 로그인 전" 으로 보인다
    await page.locator('select.admin__add').selectOption({ index: 1 })
    await page.locator('input[placeholder="예: 2026년 비용 정산 업무 지원"]').fill('첫 주 자산 담당 미리 배정')
    await page.getByRole('button', { name: '저장', exact: true }).click()
    await expect(page.getByText('저장했습니다. 다음 요청부터 적용됩니다.')).toBeVisible()
  })

  test('로그인 화면 — 주 버튼 하나, 관리자 로그인을 눌러야 칸이 펼쳐진다', async ({ browser }) => {
    const { ctx, page } = await guest(browser)
    const errors = watchErrors(page)
    await page.goto('/ko/login')
    await expect(page.getByRole('button', { name: '회사 계정으로 로그인' })).toBeVisible()
    await expect(page.locator('#email')).toBeHidden()
    await shot(page, 'login-1280')
    await page.locator('summary', { hasText: '관리자 로그인' }).click()
    await expect(page.locator('#email')).toBeVisible()
    await expect(page.locator('#password')).toBeVisible()
    await shot(page, 'login-admin-1280')
    expect(errors).toEqual([])
    await ctx.close()
  })

  test('명단 밖 — 계정을 만들지 않고 한 문장으로 거절', async ({ browser }) => {
    const { ctx, page } = await guest(browser)
    mock.setNextUser(outsider)
    await page.goto('/ko/login')
    await page.getByRole('button', { name: '회사 계정으로 로그인' }).click()
    await page.waitForURL(/\/ko\/login\?error=/)
    await expect(page.locator('main.login p[role=alert]')).toHaveText('이 계정으로는 로그인할 수 없습니다. 관리자에게 문의하십시오.')
    expect(page.url()).not.toContain('NOT_LISTED')
    await shot(page, 'denied-1280')
    await ctx.close()
  })

  test('재직 — 첫 로그인 때 계정이 생기고 들어간다', async ({ browser }) => {
    const { ctx, page } = await guest(browser)
    mock.setNextUser(active)
    await page.goto('/ko/login')
    await page.getByRole('button', { name: '회사 계정으로 로그인' }).click()
    await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20_000 })
    await expect(page.locator('aside nav a').first()).toBeVisible()
    await ctx.close()
  })

  test('390px · 어두운 화면 — 넘치지 않는다', async ({ browser }) => {
    const { ctx, page } = await guest(browser, 390, 'dark')
    await page.goto('/ko/login')
    await page.locator('summary', { hasText: '관리자 로그인' }).click()
    expect(await overflowsX(page)).toBe(false)
    await shot(page, 'login-390-dark', true)
    await ctx.close()
  })

  test('사용자 계정의 마지막 로그인 칸 · 접속 보안 상태 줄', async ({ page }) => {
    await page.goto('/ko/admin/users')
    const row = page.locator('table.logins tbody tr').filter({ hasText: waiting.email })
    await expect(row).toContainText('첫 로그인 전')
    await expect(page.locator('table.logins .logins__last').filter({ hasText: /^\d{4}\/\d{2}\/\d{2}$/ }).first()).toBeVisible()
    await shot(page, 'admin-users-1280')

    await page.goto('/ko/settings/ip')
    const line = page.locator('.ip-guard__company')
    await expect(line).toContainText('회사 계정 로그인 · 켜짐 · 공급자 예시 회사 계정 · 마지막 로그인')
    await shot(page, 'access-security-1280')

    // 로그인 이력 — 명단 밖 거절이 "명단 밖" 꼬리표로 남는다
    await page.goto('/ko/settings/login-log')
    await expect(page.locator('.login-log__tag', { hasText: '명단 밖' }).first()).toBeVisible()
    await shot(page, 'login-log-1280')
  })
})
