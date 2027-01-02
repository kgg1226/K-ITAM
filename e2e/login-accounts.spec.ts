import { expect, test } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 왼쪽 메뉴 계정 — 로그인 계정 목록과 최고 관리자 이관 · 해제 · 계정 삭제(03-flows 4 · 22). 이관은 **"최고 관리자 유지"** 로만 저장하고 곧바로
 * 해제한다 — 테스트 계정이 최고 관리자에서 빠지면 뒤의 테스트가 모두 막힌다. 내려놓는 길은 DB 테스트(tests/app/superadmin.db.test.ts)가 본다.
 */
test('최고 관리자를 이관(내 권한 유지)하고 그 줄에서 해제한 뒤 계정을 삭제하면, 목록에서 빠지고 로그인할 수 없다', async ({ page, playwright, baseURL }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const email = `e2e-super-${tag}@example.com`
  const name = `이관대상${tag}`
  const made = await page.request.post('/api/directory/people', { data: { email, name, orgId: null, jobRoleId: null } })
  expect(made.status()).toBe(201)
  const granted = (await (await page.request.post('/api/admin/accounts', {
    data: { personId: ((await made.json()) as { id: string }).id },
  })).json()) as { userId: string; tempPassword: string }

  const line = page.locator(`table.logins tr[data-user="${granted.userId}"]`)
  /** 그 사람으로 로그인해 본 응답 코드. 로그인은 IP 마다 10초에 한 번이라 부를 때마다 다른 IP 를 쓴다 */
  const signIn = async (ip: string) => {
    const other = await playwright.request.newContext({ baseURL, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { origin: baseURL!, 'x-real-ip': ip } })
    const status = (await other.post('/api/auth/sign-in/email', { data: { email, password: granted.tempPassword } })).status()
    await other.dispose()
    return status
  }
  const search = async (q: string) => { await page.goto(`/ko/admin/users?q=${encodeURIComponent(q)}`) }

  // ── 한 번도 로그인하지 않은 계정은 후보에 "첫 로그인 전" 태그로 남고 선택할 수 없다 ──
  await page.goto('/ko/admin/users')
  const dlg = page.getByRole('dialog', { name: '최고 관리자 이관' })
  await page.getByRole('button', { name: '이관', exact: true }).click()
  await dlg.getByRole('button', { name: '이관', exact: true }).click()
  await expect(dlg.getByRole('alert')).toHaveText('새 최고 관리자를 선택하십시오.')
  await dlg.locator('.pick--one button').first().click()
  await dlg.locator('input.pick__search').fill(email)
  const option = dlg.locator(`[role="option"][data-id="${granted.userId}"]`)
  await expect(option).toHaveAttribute('aria-disabled', 'true')
  await expect(option.locator('.tag')).toHaveText('첫 로그인 전')
  await page.goto('/ko/admin/users')

  // ── 그 사람이 한 번 로그인한 뒤에는 이관할 수 있다 ──
  expect(await signIn('198.51.100.241')).toBe(200)
  await page.getByRole('button', { name: '이관', exact: true }).click()
  await dlg.locator('.pick--one button').first().click()
  await dlg.locator('input.pick__search').fill(email)
  await expect(option).not.toHaveAttribute('aria-disabled', 'true')
  await option.click()
  // 내려놓는 선택이면 다시 로그인해야 한다고 알리고, "최고 관리자 유지" 면 그 줄이 사라진다
  const mine = dlg.getByRole('radio', { name: '최고 관리자 유지' })
  if (await mine.count()) {
    await dlg.getByRole('radio', { name: '권한 없음' }).check()
    await expect(dlg.getByRole('status')).toContainText('이관하면 다시 로그인해야 하며')
    await mine.check()
  } else await dlg.getByLabel('이관한 뒤 내 권한').selectOption({ label: '최고 관리자 유지' })
  await expect(dlg.getByRole('status')).not.toContainText('다시 로그인')
  await dlg.getByRole('button', { name: '이관', exact: true }).click()
  await expect(dlg.getByRole('alert')).toHaveText('변경 사유를 입력하십시오.')
  const why = `E2E 이관 ${tag}`
  await dlg.getByLabel(/^변경 사유/).fill(why)
  await dlg.getByRole('button', { name: '이관', exact: true }).click()
  await expect(dlg).toBeHidden()

  // ── 목록에 최고 관리자가 둘 — 다른 사람 줄에 [해제], 내 줄에 [이관]. 390px 에서도 옆으로 밀리지 않는다 ──
  await search(email)
  await expect(line).toContainText('최고 관리자')
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await overflowsX(page)).toBe(false)
  await page.setViewportSize({ width: 1280, height: 900 })
  await line.getByRole('button', { name: `${name}(${email}) 최고 관리자 해제` }).click()
  const release = page.getByRole('dialog', { name: '최고 관리자 해제' })
  await expect(release).toContainText('권한 그룹 없음')
  await release.getByLabel(/^변경 사유/).fill(`${why} 해제`)
  await release.getByRole('button', { name: '해제', exact: true }).click()
  await expect(release).toBeHidden()
  await expect(line).not.toContainText('최고 관리자')

  // ── [삭제] — 다른 사람의 줄에만 있다. 사유를 입력하고 삭제하면 줄이 사라지고, 그 비밀번호로 로그인할 수 없다 ──
  await expect(line.getByRole('button')).toHaveCount(1)
  await line.getByRole('button', { name: `${name}(${email}) 계정 삭제` }).click()
  const del = page.getByRole('dialog', { name: '계정 삭제' })
  await expect(del).toContainText('권한 그룹 없음')
  await del.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(del.getByRole('alert')).toHaveText('변경 사유를 입력하십시오.')
  await del.getByLabel(/^변경 사유/).fill(`${why} 삭제`)
  await del.getByRole('button', { name: '삭제', exact: true }).click()
  await expect(line).toHaveCount(0)
  expect(await signIn('198.51.100.242')).toBe(401)

  // ── 본인 줄에는 [삭제]가 없고, 목록은 사용 중인 계정으로 열린다 ──
  await page.goto('/ko/admin/users')
  const filter = page.getByRole('navigation', { name: '계정 필터' })
  await expect(filter.locator('.status-btn--on')).toHaveText(/^사용 중/)
  await expect(page.locator('table.logins tr').filter({ hasText: '(본인)' }).getByRole('button', { name: /계정 삭제$/ })).toHaveCount(0)

  // ── 삭제한 사람은 [계정 생성]의 후보로 돌아온다 ──
  await page.getByRole('button', { name: '계정 생성' }).click()
  await page.locator('#grant-person').click()
  await page.locator('.admin__grant input.pick__search').fill(email)
  await expect(page.locator('.admin__grant [role="option"]')).toHaveCount(1)
  await expect(page.locator('.admin__grant [role="option"]')).not.toHaveAttribute('aria-disabled', 'true')

  // ── 권한 변경 기록에 세 줄이 사유와 함께 남는다 ──
  await page.goto('/ko/admin/log')
  const log = page.locator('.admin__table--log tbody tr').filter({ hasText: why })
  await expect(log).toHaveCount(3)
  await expect(log.filter({ hasText: `${why} 삭제` })).toContainText('계정 삭제')
  expect(errors).toEqual([])
})
