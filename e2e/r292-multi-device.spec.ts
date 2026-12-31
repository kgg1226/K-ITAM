// 동시 로그인 · 멀티 디바이스(03-flows 1 "동시 로그인 · 멀티 디바이스", 03-decisions 13-348 · 리뷰 R-292).
// 크롬의 가상 인증기(CDP WebAuthn)로 실제 패스키 창 · IndexedDB 키를 쓴다 — 이 기기 등록 → 켜기 → 기기 확인 로그인 → 다른 기기 등록(코드) →
// 해제 → 끄기 → 한 사람 한 세션. 판정의 갈래(위조 · 되풀이 · 다른 계정)는 tests/app/multi-device.db.test.ts 가 본다.
// 실제 Windows · macOS · 휴대폰의 패스키 창과 분실 기기 훈련은 여기서 돌리지 않는다 — PR "검증" 칸에 적는다.
import { expect, test, type Browser, type BrowserContext, type Page } from '@playwright/test'
import { ADMIN, STATE_FILE, watchErrors } from './helpers'

test.use({ deviceScaleFactor: 2 })
test.describe.configure({ mode: 'serial' })

const DIR = 'docs/review/captures/r292'
/** 로그인 횟수 제한은 출처 IP 마다 — 브라우저 · 시도마다 다른 IP(198.51.100.192 부터) */
let ipNo = 192
const BASE = 'http://localhost:3000' // playwright.config baseURL

/** 가상 인증기 — 화면 잠금 확인까지 자동으로 통과(사람이 지문을 댄 것과 같다) */
async function authenticator(page: Page) {
  const cdp = await page.context().newCDPSession(page)
  await cdp.send('WebAuthn.enable')
  await cdp.send('WebAuthn.addVirtualAuthenticator', {
    options: { protocol: 'ctap2', transport: 'internal', hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
  })
}

async function fresh(browser: Browser, theme: 'light' | 'dark' = 'light'): Promise<{ ctx: BrowserContext; page: Page }> {
  const ctx = await browser.newContext({ storageState: { cookies: [], origins: [] }, deviceScaleFactor: 2, colorScheme: theme, extraHTTPHeaders: { 'x-real-ip': `198.51.100.${ipNo++}` } })
  // 로그인 전 화면의 테마는 쿠키 theme 이 정한다(app/layout)
  if (theme === 'dark') await ctx.addCookies([{ name: 'theme', value: 'dark', url: BASE }])
  const page = await ctx.newPage()
  await page.setViewportSize({ width: 1280, height: 860 })
  await authenticator(page)
  return { ctx, page }
}

/** 비밀번호 단계만 — 멀티 디바이스가 켜져 있으면 403 DEVICE_CHECK_REQUIRED 뒤 화면이 기기 확인을 이어 한다 */
async function passwordStep(page: Page, password: string) {
  // 로그인 속도 제한(10초 1회, 출처 IP 마다)을 기다리지 않도록 시도마다 새 IP
  await page.context().setExtraHTTPHeaders({ 'x-real-ip': `198.51.100.${ipNo++}` })
  await page.goto('/ko/login')
  await page.fill('#email', ADMIN.email)
  await page.fill('#password', password)
  const [res] = await Promise.all([
    page.waitForResponse((r) => r.url().includes('/api/auth/sign-in/email')),
    page.locator('button[type=submit]').click(),
  ])
  return res
}

/** 멀티 디바이스가 꺼진 동안 비밀번호로 들어온다 */
async function signIn(page: Page, password: string) {
  expect((await passwordStep(page, password)).ok()).toBe(true)
  await page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 20_000 })
  await page.waitForSelector('aside nav a', { timeout: 20_000 })
}

/** 처음 값 · 바뀐 값 가운데 맞는 비밀번호 — 따로 띄운 브라우저에서 api 로 본다(그 세션은 곧 다음 로그인이 끝낸다) */
async function passwordOf(browser: Browser): Promise<string> {
  const { ctx, page } = await fresh(browser)
  await page.goto('/ko/login')
  const r = await page.request.post('/api/auth/sign-in/email', {
    headers: { 'content-type': 'application/json', origin: new URL(page.url()).origin },
    data: { email: ADMIN.email, password: ADMIN.newPassword },
  })
  await ctx.close()
  return r.ok() ? ADMIN.newPassword : ADMIN.password
}

const putMd = (page: Page, on: boolean, deviceKeyId: string | null = null) => page.request.put('/api/settings/multi-device', {
  data: { on, reason: on ? '테스트 — 켬' : '테스트 — 끔', deviceKeyId }, headers: { origin: new URL(page.url()).origin },
})

/**
 * 공용 로그인 상태를 살아 있는 세션으로 저장한다 — 이 테스트는 로그인할 때마다 공용 세션을 끝내므로(한 사람 한 세션),
 * 중간에 실패해도 다음 파일이 401 을 받지 않게 정리 단계에서 부른다(리뷰 R-364). 멀티 디바이스가 켜진 채면 로그인이 기기 확인을 요구하므로 먼저 끈다.
 */
async function saveLiveState(browser: Browser, password: string) {
  const { ctx, page } = await fresh(browser)
  try {
    await signIn(page, password)
    await ctx.storageState({ path: STATE_FILE })
  } finally {
    await ctx.close()
  }
}

test('r292 이 기기 등록 → 켜기 → 기기 확인 로그인 → 코드로 다른 기기 등록 → 해제 → 끄기 → 한 사람 한 세션', async ({ browser }) => {
  test.setTimeout(240_000)
  const password = await passwordOf(browser)
  let saved = false
  try {
    saved = await scenario(browser, password)
  } finally {
    if (!saved) await saveLiveState(browser, password)
  }
})

/** 본 시나리오. 끝에서 공용 로그인 상태를 저장했으면 true */
async function scenario(browser: Browser, password: string): Promise<boolean> {
  // ── 첫 기기: 비밀번호로 들어와(멀티 디바이스 꺼짐) 이 기기를 등록한다 ──
  const one = await fresh(browser)
  const errs = watchErrors(one.page)
  await signIn(one.page, password)
  await putMd(one.page, false)
  // 앞 실행이 남긴 등록 기기를 해제한다 — 기기 목록 줄 수를 본다
  const meId = ((await (await one.page.request.get('/api/auth/get-session')).json()) as { user: { id: string } }).user.id
  const left = (await (await one.page.request.get(`/api/access/devices?user=${meId}`)).json()) as { id: string }[]
  for (const d of left) {
    const r = await one.page.request.delete('/api/access/devices', { data: { id: d.id }, headers: { origin: new URL(one.page.url()).origin } })
    expect(r.ok(), `${r.status()} ${await r.text()}`).toBe(true)
  }
  await one.page.goto('/ko/settings/ip#multi-device')
  const row = one.page.locator('#multi-device')
  await expect(row.getByRole('heading', { name: '멀티 디바이스' })).toHaveAttribute('title', /패스키/)
  // 켜려는데 이 기기가 등록 기기가 아니면 저장이 막히고 회색 링크 "이 기기 등록"
  await row.getByRole('checkbox', { name: '멀티 디바이스' }).check()
  await row.getByLabel('변경 사유').fill('테스트 — 켬')
  await expect(row.getByRole('button', { name: '저장' })).toBeDisabled()
  await expect(row.getByRole('button', { name: '저장' })).toHaveAttribute('title', '이 기기를 먼저 등록')
  await row.scrollIntoViewIfNeeded()
  await row.screenshot({ path: `${DIR}/access-row-unregistered-1280-light.png` })
  await row.getByRole('button', { name: '이 기기 등록' }).click()
  await expect(row.getByRole('button', { name: '이 기기 등록' })).toHaveCount(0, { timeout: 20_000 })
  await expect(row.getByRole('button', { name: '저장' })).toBeEnabled()
  await row.getByRole('button', { name: '저장' }).click()
  const dlg = one.page.getByRole('dialog', { name: '멀티 디바이스 켜기' })
  await expect(dlg.locator('.features__counts')).toHaveText(/^등록 기기 없는 사용자 \d+명 · 다음 로그인 때 코드 필요$/)
  await dlg.screenshot({ path: `${DIR}/confirm-on-1280-light.png` })
  await dlg.getByRole('button', { name: '저장' }).click()
  await expect(dlg).toBeHidden()
  await expect(row.getByRole('checkbox', { name: '멀티 디바이스' })).toBeChecked()

  try {
    // 일반 설정 "등록 기기" — 이 기기 태그
    await one.page.goto('/ko/settings')
    const card = one.page.locator('#devices')
    await expect(card.getByRole('heading', { name: '등록 기기' })).toBeVisible()
    await expect(card.locator('.devices__here')).toHaveText('이 기기')
    await card.screenshot({ path: `${DIR}/devices-card-1280-light.png` })

    // ── 같은 기기에서 다시 로그인 — 비밀번호 뒤 패스키 확인으로 들어온다 ──
    await one.ctx.clearCookies()
    // 서버가 기기를 거절하면(다른 계정의 패스키 등) 무채색 band — 한 번만 응답을 바꿔 본다
    await one.page.route('**/api/auth/passkey/verify-authentication', (r) => r.fulfill({ status: 403, contentType: 'application/json', body: JSON.stringify({ code: 'DEVICE_NOT_REGISTERED' }) }), { times: 1 })
    expect((await passwordStep(one.page, password)).status()).toBe(403)
    const band = one.page.locator('p.login__band')
    await expect(band).toHaveText('등록된 기기가 아닙니다 · 관리자에게 등록 코드 요청')
    await one.page.locator('.login__card').screenshot({ path: `${DIR}/login-band-not-registered-1280-light.png` })
    expect((await passwordStep(one.page, password)).status()).toBe(403)
    await one.page.waitForURL((u) => !u.pathname.includes('/login'), { timeout: 30_000 })
    await one.page.waitForSelector('aside nav a')
    const first = await one.page.request.get('/api/auth/get-session')
    const me = ((await first.json()) as { user: { id: string } }).user.id

    // ── 등록 안 된 둘째 기기 — 비밀번호 뒤 곧장 기기 등록 화면 ──
    for (const theme of ['light', 'dark'] as const) {
      const two = await fresh(browser, theme)
      expect((await passwordStep(two.page, password)).status()).toBe(403)
      await two.page.waitForURL('**/ko/device-register', { timeout: 20_000 })
      await expect(two.page.locator('.login__hint')).toHaveText('관리자에게 등록 코드 요청')
      await two.page.locator('.login__card').screenshot({ path: `${DIR}/device-register-1280-${theme}.png` })
      await two.page.fill('#device-code', 'zzzz-zzzz')
      await two.page.getByRole('button', { name: '등록' }).click()
      await expect(two.page.locator('.login__notice')).toHaveText('코드가 맞지 않거나 만료됨')
      if (theme === 'light') await two.page.locator('.login__card').screenshot({ path: `${DIR}/device-register-wrong-1280-light.png` })
      if (theme === 'dark') {
        // 로그아웃 — 단계 쿠키를 지우고 로그인 화면
        await two.page.getByRole('button', { name: '로그아웃' }).click()
        await two.page.waitForURL('**/ko/login')
        await two.ctx.close()
        break
      }
      // 최고 관리자가 첫 기기에서 코드를 발급한다(계정 › 이름 › ⋯)
      await one.page.goto(`/ko/admin/users?user=${me}`)
      await one.page.locator('.admin__name .more__btn').click()
      await one.page.getByRole('button', { name: '기기 등록 코드 발급' }).click()
      const codeDlg = one.page.getByRole('dialog', { name: '기기 등록 코드' })
      const shown = (await codeDlg.locator('.devcode').textContent({ timeout: 10_000 }))!
      expect(shown).toMatch(/^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/)
      await expect(codeDlg.locator('.devcode__note')).toHaveText('15분 뒤 만료 · 한 번만 표시')
      await codeDlg.screenshot({ path: `${DIR}/code-dialog-1280-light.png` })
      await codeDlg.getByRole('button', { name: '닫기' }).click()

      await two.page.fill('#device-code', shown.toLowerCase())
      await two.page.getByRole('button', { name: '등록' }).click()
      await two.page.waitForURL((u) => !u.pathname.includes('/device-register'), { timeout: 30_000 })
      await two.page.waitForSelector('aside nav a')

      // 첫 기기의 세션은 그대로다(멀티 디바이스 — 같은 기기의 앞 세션만 끝낸다)
      expect((await one.page.request.get('/api/auth/get-session')).status()).toBe(200)

      // 첫 기기에서 둘째 기기를 해제한다 — 확인 창 "이 기기의 세션이 끝남"
      await one.page.goto('/ko/settings')
      const rows = one.page.locator('#devices tbody tr')
      await expect(rows).toHaveCount(2)
      // "이 기기" 태그는 브라우저 저장소를 읽은 뒤 표시된다 — 태그가 보이기 전에 찾으면 두 줄이 모두 "태그 없는 줄" 이다(리뷰 R-364)
      await expect(one.page.locator('#devices .devices__here')).toHaveCount(1)
      const other = rows.filter({ hasNot: one.page.locator('.devices__here') })
      await other.getByRole('button', { name: '해제' }).click()
      const rv = one.page.getByRole('dialog', { name: /^기기 해제 — / })
      await expect(rv.locator('.features__counts')).toHaveText('이 기기의 세션이 끝남')
      await rv.screenshot({ path: `${DIR}/revoke-dialog-1280-light.png` })
      await rv.getByRole('button', { name: '해제' }).click()
      await expect(rows).toHaveCount(1)

      // 둘째 기기 — 다음 요청에서 로그인 화면, band "이 기기의 등록이 해제되었습니다."
      await two.page.goto('/ko')
      await two.page.waitForURL('**/ko/login?ended=revoked**')
      await expect(two.page.locator('p.login__band')).toHaveText('이 기기의 등록이 해제되었습니다.')
      await two.page.locator('.login__card').screenshot({ path: `${DIR}/login-band-revoked-1280-light.png` })
      await two.ctx.addCookies([{ name: 'theme', value: 'dark', url: BASE }])
      await two.page.reload()
      await expect(two.page.locator('html')).toHaveAttribute('data-theme', 'dark')
      await two.page.locator('.login__card').screenshot({ path: `${DIR}/login-band-revoked-1280-dark.png` })
      await two.ctx.close()
    }
  } catch (e) {
    // 실패해도 켜진 채로 두지 않는다 — 첫 기기 세션이 없으면 서버 명령(npm run multi-device:off)으로 끈다
    await putMd(one.page, false).catch(() => null)
    throw e
  }
  expect((await putMd(one.page, false)).ok()).toBe(true)

  // ── 꺼짐: 한 사람 한 세션 — 셋째 브라우저로 로그인하면 첫 기기의 세션이 끝난다 ──
  const three = await fresh(browser)
  await signIn(three.page, password)
  await one.page.goto('/ko')
  await one.page.waitForURL('**/ko/login?ended=elsewhere**')
  const band = one.page.locator('p.login__band')
  await expect(band).toHaveText('다른 곳에서 로그인해 이 세션이 종료되었습니다.')
  await expect(band).toHaveAttribute('title', /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/)
  await one.page.locator('.login__card').screenshot({ path: `${DIR}/login-band-elsewhere-1280-light.png` })
  await one.ctx.addCookies([{ name: 'theme', value: 'dark', url: BASE }])
  await one.page.reload()
  await expect(one.page.locator('html')).toHaveAttribute('data-theme', 'dark')
  await one.page.locator('.login__card').screenshot({ path: `${DIR}/login-band-elsewhere-1280-dark.png` })
  // 공용 로그인 상태를 살아 있는 세션으로 — 다음 테스트가 쓴다
  await three.ctx.storageState({ path: STATE_FILE })
  await one.ctx.close()
  await three.ctx.close()
  expect(errs.filter((e) => !/403|401/.test(e))).toEqual([])
  return true
}
