import { expect, test, type APIRequestContext, type Browser, type Page } from '@playwright/test'
import { ADMIN } from './helpers'

/**
 * 단계 6 — 접근 통제를 **실제 요청 경로로** 본다. 판정 함수만 부르면 라이브러리가 앞에서 자른
 * 요청을 놓친다(07-pitfalls 54).
 *
 * 검증 환경에는 nginx 가 없어 `X-Real-IP` 를 채울 주체가 없다. 요청에 직접 실어 nginx 를
 * 흉내 낸다 — **흉내이고 운영의 nginx 를 확인한 것이 아니다**(05-operations "검증 범위 밖").
 *
 * 문서용 예약 대역(RFC 5737)만 쓴다. 실제 주소가 기록에 남지 않게.
 */
const HOME = '203.0.113.10'
const AWAY = '198.51.100.20'
const AWAY_2 = '198.51.100.21'
const BURST = '192.0.2.30'
const PACE = '192.0.2.40'
const OFFICE = '203.0.113.70'
const SCREEN = '192.0.2.50'
const AWAY_3 = '198.51.100.23'
const AWAY_4 = '198.51.100.24'
const ORIGIN_IP = '192.0.2.60'
const STATE = 'e2e/.auth/state.json'
const BASE = 'http://localhost:3000'

/** 같은 로그인 세션으로, 출처 IP 만 바꾼 브라우저. */
async function asIp(browser: Browser, ip: string) {
  // 변경 api 는 같은 출처만 받는다(13-46) — extraHTTPHeaders 를 스스로 주면 설정의 Origin 이 통째로 덮이므로 함께 싣는다
  const ctx = await browser.newContext({ storageState: STATE, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  return { ctx, page: await ctx.newPage() }
}

/**
 * 시작과 끝에 IP 제한을 끄고 목록을 비운다. 다른 e2e 가 막히지 않게.
 * **proxy 의 설정 캐시(5초)가 풀릴 때까지 기다린다** — 끄자마자 다음 파일이 시작되면 헤더 없는
 * 요청(출처 IP 모름)이 목록 밖으로 읽혀 403 을 받는다. 계약 e2e 두 건이 그렇게 깨졌다.
 */
async function tidy(browser: Browser) {
  const { ctx } = await asIp(browser, HOME)
  const api = ctx.request
  const g = await (await api.get('/api/ip-guard/setting')).json()
  if (g.state !== 'OFF') await api.patch('/api/ip-guard/setting', { data: { enabled: false, version: g.version } })
  for (const e of g.entries ?? []) await api.delete(`/api/ip-guard/allow/${e.id}`)
  await ctx.close()

  const plain = await browser.newContext({ storageState: STATE })
  await expect.poll(async () => (await plain.request.get('/ko')).status(), { timeout: 15_000 }).not.toBe(403)
  await plain.close()
}

/**
 * 로그인 시도용 요청 묶음. **쿠키를 비운 채로 만든다** — 프로젝트 설정의 로그인 상태를 물려받으면
 * 세션이 실려 가 proxy 가 먼저 403 을 내고, 로그인 훅까지 가지 않는다(처음 이 테스트가 그렇게 틀렸다).
 */
const anonymous = (playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }) =>
  playwright.request.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] } })

async function signIn(api: APIRequestContext, ip: string, password: string) {
  return api.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email: ADMIN.email, password },
  })
}

test.describe.configure({ mode: 'serial' })

test.beforeAll(async ({ browser }) => { await tidy(browser) })
test.afterAll(async ({ browser }) => { await tidy(browser) })

test('IP 제한 — 현재 IP 가 미리 채워지고, 켜면 15분 확인 띠가 뜨고, 확인하면 켜짐이 된다', async ({ browser }) => {
  const { ctx, page } = await asIp(browser, HOME)
  await page.goto('/ko/settings/ip')
  // 첫 줄은 제한 대상의 수다 — 최고 관리자와 지정 대상(03-decisions 7-8, screens.md "IP 제한 설정")
  await expect(page.locator('.ip-guard__scope')).toHaveText(/^제한 대상 — 최고 관리자 \d+명 · 지정 대상 \d+명/)
  await expect(page.getByText(`지금 접속한 IP: ${HOME}`)).toBeVisible()

  const cidr = page.locator('.ip-guard__add input').first()
  await expect(cidr).toHaveValue(`${HOME}/32`)
  await page.locator('.ip-guard__add input').nth(1).fill('e2e 본사')
  await page.click('.ip-guard__add button[type=submit]')
  await expect(page.locator('.ip-guard__list tbody tr')).toHaveCount(1)

  await page.getByRole('button', { name: 'IP 제한 켜기' }).click()
  const band = page.locator('.band--wait')
  await expect(band).toBeVisible()
  await expect(band).toContainText('확인하지 않으면 IP 제한이 저절로 꺼집니다')
  await expect(page.locator('.ip-guard__pill')).toHaveText('확인 대기')

  await page.getByRole('button', { name: '접속 확인 — 이대로 유지' }).click()
  await expect(page.locator('.ip-guard__pill')).toHaveText('켜짐')
  await expect(band).toHaveCount(0)
  await ctx.close()
})

test('목록 밖의 시스템 운영자는 막히고, 목록 안에서는 들어간다', async ({ browser }) => {
  // proxy 의 설정 캐시(5초)가 지나기를 기다리지 않도록 몇 번 다시 본다.
  const away = await asIp(browser, AWAY)
  await expect.poll(async () => (await away.ctx.request.get('/ko')).status(), { timeout: 15_000 }).toBe(403)
  expect(await (await away.ctx.request.get('/ko')).text()).toContain('접속이 허용되지 않은 네트워크입니다')
  // 인증 api 도 막힌다 — 훔친 세션으로 비밀번호 변경 같은 것을 못 부르게
  expect((await away.ctx.request.get('/api/auth/get-session')).status()).toBe(403)
  await away.ctx.close()

  const home = await asIp(browser, HOME)
  expect((await home.ctx.request.get('/ko')).status()).toBe(200)
  await home.ctx.close()
})

test('목록 밖에서의 시스템 운영자 로그인은 비밀번호가 맞아도 403 이고, 로그인 이력에 거부로 남는다', async ({ browser, playwright }) => {
  const api = await anonymous(playwright)
  // 시드 비밀번호는 첫 로그인에서 바뀐다. 맞는 쪽이 403, 틀린 쪽은 401 이다.
  // 두 번째 시도는 다른 IP 로 — 같은 IP 면 속도 제한(10초 1회)에 걸려 429 다
  const a = await signIn(api, AWAY, ADMIN.newPassword)
  const statuses = [a.status()]
  if (a.status() === 401) statuses.push((await signIn(api, AWAY_2, ADMIN.password)).status())
  expect(statuses).toContain(403)
  await api.dispose()

  const { ctx, page } = await asIp(browser, HOME)
  // 결과 버튼 "허용되지 않은 IP"(03-decisions 13-42) — 거부 가운데 허용 목록 밖
  await page.goto('/ko/settings/login-log?result=IP_NOT_ALLOWED')
  const row = page.locator('.login-log__table tbody tr').filter({ hasText: AWAY }).first()
  await expect(row).toContainText('허용되지 않은 IP')
  await ctx.close()
})

/** 로그인 화면에서 한 번 누르고 응답을 받는다. 로그인 상태를 물려받지 않는다. */
async function screenSignIn(browser: Browser, opts: { ip: string; base?: string; password: string }) {
  const ctx = await browser.newContext({
    baseURL: opts.base ?? BASE,
    storageState: { cookies: [], origins: [] },
    extraHTTPHeaders: { 'x-real-ip': opts.ip },
  })
  const page = await ctx.newPage()
  await page.goto('/ko/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', opts.password)
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/sign-in/email')),
    page.click('button[type=submit]'),
  ])
  return { ctx, page, status: res.status() }
}

test('로그인 화면은 403 의 이유를 코드로 가른다 — 목록 밖은 네트워크 문구, 오리진이 다르면 설정 문구(R-21)', async ({ browser }) => {
  const alert = (p: Page) => p.locator('main.login p[role=alert]')

  // 목록 밖의 시스템 운영자 — 비밀번호가 맞으면 403 IP_NOT_ALLOWED. 시드 비밀번호는 첫 로그인에서 바뀐다
  let away = await screenSignIn(browser, { ip: AWAY_3, password: ADMIN.newPassword })
  if (away.status === 401) {
    await away.ctx.close()
    away = await screenSignIn(browser, { ip: AWAY_4, password: ADMIN.password })
  }
  expect(away.status).toBe(403)
  await expect(alert(away.page)).toHaveText('접속이 허용되지 않은 네트워크입니다.')
  await away.ctx.close()

  // 오리진이 BETTER_AUTH_URL(localhost)과 다르다 — 서버 설정 문제. IP 를 말하지 않는다.
  // 2026-11-18 Vercel 검증 환경에서 이것이 IP 문구로 보였다.
  const other = await screenSignIn(browser, { ip: ORIGIN_IP, base: 'http://127.0.0.1:3000', password: ADMIN.newPassword })
  expect(other.status).toBe(403)
  await expect(alert(other.page)).toHaveText('서버 설정 문제로 로그인할 수 없습니다. 관리자에게 알려 주십시오.')
  await other.ctx.close()
})

test('끄면 바로 풀린다 — 끄는 쪽에는 유예가 없다', async ({ browser }) => {
  const { ctx, page } = await asIp(browser, HOME)
  await page.goto('/ko/settings/ip')
  await page.getByRole('button', { name: 'IP 제한 끄기' }).click()
  await expect(page.locator('.ip-guard__pill')).toHaveText('꺼짐')
  await ctx.close()

  const away = await asIp(browser, AWAY)
  await expect.poll(async () => (await away.ctx.request.get('/ko')).status(), { timeout: 15_000 }).toBe(200)
  await away.ctx.close()
})

test('로그인은 IP 당 10초 1회다 — 2회째가 429 이고 남은 초를 헤더로 알려 준다 (R-9)', async ({ playwright }) => {
  const api = await anonymous(playwright)
  const first = await signIn(api, PACE, 'wrong-password-for-e2e')
  const second = await signIn(api, PACE, 'wrong-password-for-e2e')
  expect([first.status(), second.status()]).toEqual([401, 429])
  const after = Number(second.headers()['x-retry-after'])
  expect(after).toBeGreaterThanOrEqual(1)
  expect(after).toBeLessThanOrEqual(10)
  await api.dispose()
})

test('같은 IP 에서 로그인이 1초에 3번 오면 그 IP 만 막히고, 해제하면 다시 들어온다 (R-9)', async ({ browser, playwright }) => {
  const api = await anonymous(playwright)
  const wrong = 'wrong-password-for-e2e'
  const statuses = await Promise.all(Array.from({ length: 3 }, () => signIn(api, BURST, wrong).then((r) => r.status())))
  // 첫째는 처리(401), 둘째는 속도 제한(429), 셋째는 proxy 가 버스트로 막는다(403).
  // 429 로 돌려보낸 요청도 proxy 는 이미 셌다 — 둘은 모순이 아니다(03-flows 1)
  expect([...statuses].sort()).toEqual([401, 403, 429])

  expect((await api.get('/ko/login', { headers: { 'x-real-ip': BURST } })).status()).toBe(403)
  // 계정은 막지 않는다 — 다른 IP 의 로그인 화면은 열린다
  expect((await api.get('/ko/login', { headers: { 'x-real-ip': AWAY } })).status()).toBe(200)

  const { ctx, page } = await asIp(browser, HOME)
  // 차단 목록은 관리자 설정 › 접속 보안 탭에 있다(05-questions X-8 (ㄱ), 단계 U-6 — 로그인 이력에서 옮겼다)
  await page.goto('/ko/settings/ip')
  const row = page.locator('.login-log__blocks tbody tr').filter({ hasText: BURST })
  await expect(row).toHaveCount(1)
  await expect(row).toContainText('로그인 시도 1초에')
  await row.getByRole('button', { name: '차단 해제' }).click()
  await expect(row).toHaveCount(0)
  await expect(page.locator('.login-log__released')).toContainText(BURST)
  await ctx.close()

  await expect.poll(async () => (await api.get('/ko/login', { headers: { 'x-real-ip': BURST } })).status(), { timeout: 15_000 }).toBe(200)
  await api.dispose()
})

test('허용 목록 IP 는 1초에 3번 와도 막지 않는다 — 사무실 NAT (R-9). 속도 제한은 그대로 받는다', async ({ browser, playwright }) => {
  const { ctx } = await asIp(browser, HOME)
  expect((await ctx.request.post('/api/ip-guard/allow', { data: { cidr: OFFICE, note: 'e2e 사무실' } })).status()).toBe(201)
  await ctx.close()
  // proxy 의 목록 캐시(5초)가 새 목록을 읽을 때까지 기다린다. 여기서 로그인 요청으로 재 보면 그 자체가 버스트다.
  await new Promise((r) => setTimeout(r, 6_000))

  const api = await anonymous(playwright)
  const statuses = await Promise.all(Array.from({ length: 3 }, () => signIn(api, OFFICE, 'wrong-password-for-e2e').then((r) => r.status())))
  expect([...statuses].sort()).toEqual([401, 429, 429])
  expect((await api.get('/ko/login', { headers: { 'x-real-ip': OFFICE } })).status()).toBe(200)
  await api.dispose()
})

test('로그인 화면은 속도 제한에 걸리면 남은 초를 세고 그동안 버튼을 막는다 (R-9)', async ({ browser }) => {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': SCREEN } })
  const page = await ctx.newPage()
  await page.goto('/ko/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', 'wrong-password-for-e2e')
  const button = page.locator('button[type=submit]')
  await button.click()
  const alert = page.locator('main.login p[role=alert]')
  await expect(alert).toHaveText('아이디 또는 비밀번호가 올바르지 않습니다.')

  // 실패하면 비밀번호 칸이 빈다(13-191, 리뷰 R-108) — 다시 적고 곧바로 누른다
  await expect(page.locator('#password')).toHaveValue('')
  await page.fill('#password', 'wrong-password-for-e2e')
  await button.click()
  await expect(alert).toContainText('초 뒤에 다시 시도할 수 있습니다')
  await expect(button).toBeDisabled()
  await expect(button).toContainText('초 뒤 다시 시도')
  // 남은 초가 지나면 저절로 풀린다 — 새로 고침하지 않아도
  await expect(button).toBeEnabled({ timeout: 12_000 })
  await expect(button).toHaveText('로그인')
  await ctx.close()
})

test('로그인 이력은 기기와 "새 기기" 를 보여 준다', async ({ browser }) => {
  const { ctx, page } = await asIp(browser, HOME)
  await page.goto('/ko/settings/login-log?result=SUCCESS')
  const rows = page.locator('.login-log__table tbody tr')
  await expect(rows.first()).toContainText('성공')
  // setup 의 로그인이 처음 보는 브라우저였다 — 새 기기 꼬리표가 하나는 있다
  await expect(page.locator('.login-log__table .tag', { hasText: '새 기기' }).first()).toBeVisible()
  await ctx.close()
})

test('가입 주소는 거절된다 — 계정은 가입으로 생기지 않는다(03-decisions S-1)', async ({ playwright }) => {
  // 다른 테스트의 속도 제한과 섞이지 않게 자기 출처 IP 를 쓴다(문서용 예약 대역).
  const ctx = await playwright.request.newContext({
    baseURL: BASE,
    extraHTTPHeaders: { 'x-real-ip': '192.0.2.70', origin: BASE },
  })
  const email = `e2e-signup-${Date.now()}@example.com`
  const password = 'sign-up-probe-123456'
  const res = await ctx.post('/api/auth/sign-up/email', { data: { email, password, name: '가입 테스트' } })
  expect(res.status()).toBe(400)
  // 만들어지지 않았으므로 그 이메일로는 로그인할 수 없다
  const signIn = await ctx.post('/api/auth/sign-in/email', { data: { email, password } })
  expect(signIn.status()).toBe(401)
  await ctx.dispose()
})

test('변경 api 는 같은 출처만 — 다른 출처 · 같은 사이트의 다른 출처 · 출처 없는 요청은 403 CROSS_ORIGIN 이고 아무것도 바뀌지 않는다(13-46)', async ({ browser, playwright, page }) => {
  const name = `E2E 출처 ${Date.now()}`
  const body = { data: { name, cia: { c: 1, i: 1, a: 1 } } }
  const roles = async () => ((await (await page.request.get('/api/directory/job-roles')).json()) as { name: string }[]).map((r) => r.name)

  // 다른 출처 — 로그인 쿠키가 실려도 막힌다. 세션을 읽기 전에 막으므로 까닭은 출처다
  const evil = await browser.newContext({ storageState: STATE, extraHTTPHeaders: { origin: 'http://evil.example' } })
  const r1 = await evil.request.post('/api/directory/job-roles', { ...body, headers: { 'sec-fetch-site': 'cross-site' } })
  expect(r1.status()).toBe(403)
  expect(await r1.json()).toMatchObject({ code: 'CROSS_ORIGIN' })
  // 같은 사이트의 다른 출처(다른 포트) — SameSite=Lax 쿠키가 막지 못하는 경우
  const r2 = await evil.request.post('/api/directory/job-roles', { ...body, headers: { origin: 'http://localhost:3001', 'sec-fetch-site': 'same-site' } })
  expect(r2.status()).toBe(403)
  // 조회는 출처를 보지 않는다
  expect((await evil.request.get('/api/directory/job-roles')).status()).toBe(200)
  await evil.close()

  // 출처도 Sec-Fetch-Site 도 없는 호출(브라우저가 아님). 따로 만든 묶음도 설정의 Origin 을 물려받으므로 머리글을 비워 덮는다
  const bare = await playwright.request.newContext({ baseURL: BASE, storageState: STATE, extraHTTPHeaders: {} })
  expect((await bare.post('/api/directory/job-roles', body)).status()).toBe(403)
  await bare.dispose()
  expect(await roles()).not.toContain(name)

  // 같은 출처는 그대로 통과한다
  expect((await page.request.post('/api/directory/job-roles', body)).status()).toBe(201)
  expect(await roles()).toContain(name)
})
