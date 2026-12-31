import { randomBytes } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-75(QA 순회 2026-12-03 셋째 #3, 03-decisions 13-171 ①) — 직무 및 보안 등급 화면은 `job_grade` 조회가 있어야 연다.
 *
 * - 권한 없는 일반 사용자: 조직 묶음의 탭 · 사이드바에 "직무 및 보안 등급" 이 없고, 화면 · `?role=` · `?new=1` · api 가 모두 404.
 * - 직무 **이름만** 쓰는 자리는 그대로 — 최고 관리자가 `person.job` 을 일반 사용자에게 열면 임직원 목록의 직무 필터가 그대로 걸린다.
 *   임직원 상세의 직무 이름은 누르면 404 인 링크가 아니라 글이다.
 *
 * 권한 없는 계정은 이 테스트가 만든다 — 관리자가 임직원 한 명에게 계정 생성으로 계정을 만들고(임시 비밀번호는 api 응답에서 받아
 * 메모리에만 둔다 · 찍지 않는다), 새 비밀번호도 테스트 안에서 만들어 쓰고 버린다. 출처 IP 는 문서용 예약 대역(RFC 5737)
 * 192.0.2.10 ~ 49 — 다른 테스트의 대역과 겹치지 않는다. 메일은 example.com 이다(03-decisions 13-150).
 * 정보 공개 범위는 바꾼 뒤 되돌린다 — 다른 테스트가 같은 DB 를 쓴다.
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  return (await res.json()) as T
}

/** 권한 그룹 없는 사용자 하나로 들어간 브라우저 — 비밀번호 변경까지 마친다 */
async function plainUser(browser: Browser, page: Page, tag: string, jobRoleId: string) {
  const email = `e2e-r75-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 직무 사람 ${tag}`, orgId: null, jobRoleId })
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()

  const ip = `192.0.2.${10 + (Number.parseInt(tag, 16) % 40)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 테스트와 한 버킷을 나눠 429 를 받는다(R-81)
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko/people')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  // 비밀번호 변경 화면에도 메뉴가 보인다 — 주소로 넘어갔는지 본다(07-pitfalls 47)
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user, personId: person.id }
}

/** 정보 공개 범위 `person.job` 의 일반 사용자 칸 — 지금 값을 읽고, 바꾸고, 되돌린다 */
async function jobVisibility(page: Page) {
  await page.goto('/ko/admin/visibility')
  const switches = page.locator('.vis-table tr[data-key="person.job"]').getByRole('switch')
  const read = async () => ({
    general: (await switches.nth(0).getAttribute('aria-checked')) === 'true',
    manager: (await switches.count()) > 1 ? (await switches.nth(1).getAttribute('aria-checked')) === 'true' : false,
  })
  const before = await read()
  const save = async (general: boolean, reason: string) => {
    const res = await page.request.post('/api/admin/visibility', {
      data: { changes: { 'person.job': { general, manager: before.manager } }, reason },
    })
    expect(res.status(), 'visibility').toBeLessThan(300)
  }
  return { before, save }
}

test('일반 사용자 — 직무 및 보안 등급 탭 · 사이드바 없음, 화면 · api 404, 직무 필터 · 직무 이름은 그대로 (R-75)', async ({ page, browser }) => {
  const tag = randomBytes(3).toString('hex')
  const roleName = `E2E 직무 ${tag}`
  const made = await page.request.post('/api/directory/job-roles', { data: { name: roleName, cia: { c: 3, i: 2, a: 2 } } })
  expect(made.status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const roleId = roles.find((r) => r.name === roleName)!.id

  const { ctx, user, personId } = await plainUser(browser, page, tag, roleId)
  try {
    // ── 탭 · 사이드바 — 조직 묶음은 "임직원 · 조직도" 둘 ──
    await user.goto('/ko/people')
    await expect(user.locator('main .tabs a')).toHaveText(['임직원', '조직도'])
    await expect(user.locator('nav a[href$="/settings/job-roles"]')).toHaveCount(0)
    await expect(user.getByRole('link', { name: '직무 및 보안 등급' })).toHaveCount(0)

    // ── 주소를 직접 열면 404 — 목록 · 한 직무 · 새 직무 ──
    for (const url of ['/ko/settings/job-roles', `/ko/settings/job-roles?role=${roleId}`, '/ko/settings/job-roles?new=1']) {
      const res = await user.goto(url)
      expect(res?.status(), url).toBe(404)
      await expect(user.getByText('C · I · A')).toHaveCount(0)
    }
    // ── api 도 404 — 목록 · 영향 범위 · 남은 갱신 ──
    for (const url of ['/api/directory/job-roles', `/api/directory/job-roles?impact=${roleId}`, `/api/directory/job-roles?pending=${roleId}`]) {
      const res = await user.request.get(url)
      expect(res.status(), url).toBe(404)
      expect(await res.text(), url).not.toContain('"cia"')
    }

    // ── 직무 이름만 쓰는 자리 — 최고 관리자가 `person.job` 을 일반 사용자에게 열면 직무 필터가 걸린다 ──
    // (화면 오류는 여기부터 본다 — 위의 404 는 이 테스트가 일부러 연 것이다)
    const errors = watchErrors(user)
    const vis = await jobVisibility(page)
    await vis.save(true, `E2E R-75 직무 공개 ${tag}`)
    try {
      await user.goto('/ko/people')
      const filter = user.locator('#jobRoleId')
      await expect(filter.locator('option', { hasText: roleName })).toHaveCount(1)
      await filter.selectOption({ label: roleName })
      await user.waitForURL(new RegExp(`jobRoleId=${roleId}`))
      await expect(filter).toHaveValue(roleId)
      await expect(user.locator('main a', { hasText: `E2E 직무 사람 ${tag}` }).first()).toBeVisible()

      // 임직원 상세 — 직무 이름은 보이지만 직무 화면으로 가는 링크가 아니다(누르면 404 라서)
      await user.goto(`/ko/people/${personId}`)
      const meta = user.locator('.person__meta')
      await expect(meta).toContainText(roleName)
      await expect(meta.locator('a[href*="/settings/job-roles"]')).toHaveCount(0)
    } finally {
      await vis.save(vis.before.general, `E2E R-75 직무 공개 ${tag} 되돌림`)
    }
    expect(errors).toEqual([])
  } finally {
    await ctx.close()
  }

  // 최고 관리자는 그대로 — 탭이 있고 화면이 열린다
  await page.goto('/ko/people')
  await expect(page.locator('main .tabs a', { hasText: '직무 및 보안 등급' })).toHaveCount(1)
  const res = await page.goto(`/ko/settings/job-roles?role=${roleId}`)
  expect(res?.status()).toBe(200)
  // 임직원 상세의 직무 이름은 직무 화면 링크
  await page.goto(`/ko/people/${personId}`)
  await expect(page.locator('.person__meta a[href*="/settings/job-roles"]')).toHaveText(roleName)
})
