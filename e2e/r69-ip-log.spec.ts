import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-69 — 차단한 IP 의 로그인 이력(03-decisions 13-163, screens 로그인 이력 "IP 필터" · IP 제한 설정).
 *
 * 한 IP 에서 1초에 세 번 로그인 → 자동 차단 → 접속 보안의 차단 줄 "로그인 이력 보기" → 로그인 이력 `?ip=` 에 그 IP 줄만 ·
 * 꼬리표 "IP <주소> · 필터 해제" → `ip` 만 빠진 주소로 돌아온다. 로그인 이력 조회 권한이 없는 접속 보안 조회자에게는 링크가 없다.
 *
 * 출처 IP 는 문서용 예약 대역(RFC 5737)만 쓴다 — 차단은 203.0.113.200~249(다른 시험과 겹치지 않는다), 둘째 계정의 로그인은
 * 198.51.100.200~239. 돌릴 때마다 다른 주소 — 같은 주소로 10초 안에 다시 시도하면 속도 제한(429)에 걸린다.
 * 둘째 계정의 임시 비밀번호는 api 응답에서 받아 이 시험 안에서만 쓰고 남기지 않는다(list-boxes.spec 과 같은 길).
 * 빈 DB 를 전제하지 않는다 — 자기가 만든 것만 본다. 메일은 example.com, 이름은 지어낸 것이다(03-decisions 13-150).
 */

const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown, method: 'POST' | 'PUT' = 'POST'): Promise<T> {
  const res = method === 'POST' ? await page.request.post(url, { data }) : await page.request.put(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

test('차단 줄의 "로그인 이력 보기" → 그 IP 줄만 · 꼬리표의 "필터 해제" 로 돌아온다, 로그인 이력 권한이 없으면 링크가 없다 (R-69)', async ({ page, browser, playwright }) => {
  const errors = watchErrors(page)
  const tag = String(Date.now()).slice(-6)
  const ip = `203.0.113.${200 + (Number(tag) % 50)}`

  // ── 같은 IP 에서 1초에 세 번 — 자동 차단(R-9). 앞 실행이 남긴 차단이 살아 있어도 아래는 같다 ──
  const anon = await playwright.request.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } })
  await Promise.all(Array.from({ length: 3 }, () => anon.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email: `nobody-${tag}@example.com`, password: 'e2e-not-a-password' },
  })))
  await anon.dispose()

  // ── 접속 보안 — 살아 있는 차단 줄에 "로그인 이력 보기", 이름에 IP 가 이어진다 ──
  await page.goto('/ko/settings/ip')
  const row = page.locator('.login-log__blocks tbody tr').filter({ hasText: ip })
  await expect(row).toHaveCount(1)
  const see = row.getByRole('link', { name: `로그인 이력 보기 ${ip}` })
  await expect(see).toHaveAttribute('href', `/ko/settings/login-log?ip=${ip}`)

  // ── 로그인 이력 조회 권한이 없는 접속 보안 조회자 — 줄은 보이되 링크가 없다 ──
  const email = `e2e-r69-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 접속 보안 조회 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  await post(page, '/api/admin/users', {
    userId: granted.userId, groupIds: [], levels: { access_security: 1 }, ipRestricted: false, superadmin: false, reason: 'e2e R-69 접속 보안 조회만',
  }, 'PUT')
  const themIp = `198.51.100.${200 + (Number(tag) % 40)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 시험과 한 버킷을 나눠 429 를 받는다(R-81)
  const other = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': themIp, origin: BASE } })
  const them = await other.newPage()
  const signIn = await other.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': themIp, 'content-type': 'application/json' },
    data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await them.goto('/ko/settings/ip')
  await them.waitForURL(/\/password$/)
  await them.fill('#cur', granted.tempPassword!)
  await them.fill('#new', next)
  await them.fill('#again', next)
  await them.click('button[type=submit]')
  await them.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  await them.goto('/ko/settings/ip')
  await expect(them.locator('.login-log__blocks tbody tr').filter({ hasText: ip })).toHaveCount(1)
  // 닫힌 "해제된 차단" 안까지 — 문서에 링크가 하나도 없다
  await expect(them.locator('a.login-log__see')).toHaveCount(0)
  await expect(them.locator(`a[href*="/settings/login-log"]`)).toHaveCount(0)
  await other.close()

  // ── 링크를 따라간다 — 주소에 ip=, 그 IP 줄만, 꼬리표 ──
  await see.click()
  await page.waitForURL(new RegExp(`/ko/settings/login-log\\?ip=${ip.replaceAll('.', '\\.')}$`))
  const rows = page.locator('.login-log__table tbody tr')
  await expect(rows.first()).toBeVisible()
  const ips = await rows.locator('td:nth-child(4)').allTextContents()
  expect(ips.length).toBeGreaterThan(0)
  expect(new Set(ips.map((t) => t.trim()))).toEqual(new Set([ip]))
  const chip = page.locator('.login-log__ip')
  await expect(chip).toContainText(`IP ${ip}`)
  const clear = chip.getByRole('link', { name: `필터 해제 IP ${ip}` })
  await expect(clear).toHaveAttribute('href', '/ko/settings/login-log')

  // 결과 버튼을 함께 걸면 ip 는 남는다 — 요약 띠도 같은 ip
  const filter = page.getByRole('navigation', { name: '결과 필터' })
  await filter.getByRole('link', { name: /^비밀번호 틀림/ }).click()
  await page.waitForURL(/result=FAIL/)
  expect(new URL(page.url()).searchParams.get('ip')).toBe(ip)
  for (const href of await page.locator('.summary-band a').evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''))) {
    expect(new URL(href, BASE).searchParams.get('ip'), href).toBe(ip)
  }
  // 해제는 ip 만 뺀다 — 고른 결과 버튼은 남는다
  await expect(page.locator('.login-log__ip').getByRole('link', { name: `필터 해제 IP ${ip}` }))
    .toHaveAttribute('href', '/ko/settings/login-log?result=FAIL')
  await page.locator('.login-log__ip').getByRole('link', { name: `필터 해제 IP ${ip}` }).click()
  await page.waitForURL(/\/ko\/settings\/login-log\?result=FAIL$/)
  await expect(page.locator('.login-log__ip')).toHaveCount(0)

  // ── 올바른 IPv4 한 주소가 아니면 무시하고 전체 — 오류가 아니다 ──
  for (const bad of ['203.0.113.0/24', '203.0.113', 'not-an-ip']) {
    const res = await page.goto(`/ko/settings/login-log?ip=${encodeURIComponent(bad)}`)
    expect(res?.status(), bad).toBe(200)
    await expect(page.locator('.login-log__ip'), bad).toHaveCount(0)
  }

  // ── 치우기 — 차단을 풀면 "해제된 차단" 에도 같은 링크가 있다 ──
  await page.goto('/ko/settings/ip')
  await row.getByRole('button', { name: '차단 해제' }).click()
  await expect(row).toHaveCount(0)
  const released = page.locator('.login-log__released')
  await released.locator('summary').click()
  await expect(released.getByRole('link', { name: `로그인 이력 보기 ${ip}` }).first())
    .toHaveAttribute('href', `/ko/settings/login-log?ip=${ip}`)

  expect(errors).toEqual([])
})
