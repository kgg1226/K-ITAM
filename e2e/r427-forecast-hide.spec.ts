import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-427 — 내년 소프트웨어 예상 비용을 비용 조회 권한이 있는 사람에게도 숨긴다(03-decisions 13-460 · 07-permissions-users
 * "조회 권한이 있는 사람에게도 숨기는 정보").
 * - 기본값(보임)에서는 비용 조회 계정에 카드 · 탭 · 화면 · 인상률이 모두 있다.
 * - 최고 관리자가 정보 공개 범위에서 숨기면 그 계정의 네 곳이 모두 사라진다 — 화면의 응답에도 이름이 없고, 주소는 404, 인상률을 쓰는
 *   요청 둘은 거절된다. 월간 비용과 다른 탭은 그대로이고, 최고 관리자에게는 모두 보인다. 권한 변경 기록에 보임 → 숨김이 남는다.
 * - 다시 표시하면 그대로 돌아온다.
 * 출처 IP 는 문서용 예약 대역 192.0.2.130 ~ 139. 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'
const KEY = 'cost.forecast'
const LABEL = '내년 소프트웨어 예상 비용'

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()} ${res.status() >= 400 ? await res.text() : ''}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 비용 조회 · 소프트웨어 수정 권한만 있는 사람 — 비용 권한은 있지만 최고 관리자가 아니다 */
async function costReader(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r427-${tag}@example.com`
  const levels = { cost: 1, software: 2 }
  const person = await post(page, '/api/directory/people', { email, name: `E2E 예상 비용 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  const group = await post(page, '/api/admin/groups', { id: null, name: `E2E 예상 비용 ${tag}`, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-427' })
  const ip = `192.0.2.${130 + randomInt(10)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', { data: { email, password: granted.tempPassword } })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  const cleanup = async () => {
    await ctx.close()
    await page.request.post('/api/admin/groups', { data: { id: group.id, name: `E2E 예상 비용 ${tag}`, description: null, levels, memberIds: [], reason: 'e2e R-427 정리' } })
    await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-427 정리' } })
  }
  return { user, cleanup }
}

const forecastSwitch = (page: Page) => page.locator(`.vis-table tr[data-key="${KEY}"]`).getByRole('switch')

/** 정보 공개 범위 화면의 스위치로 저장한다 — 이미 그 값이면 그대로 둔다 */
async function setForecast(page: Page, on: boolean, reason: string) {
  await page.goto('/ko/admin/visibility')
  const sw = forecastSwitch(page)
  await expect(sw).toHaveCount(1)
  if ((await sw.getAttribute('aria-checked')) === String(on)) return
  await sw.click()
  await page.fill('.admin__save input', reason)
  await page.click('.admin__save button:has-text("저장")')
  await expect(page.locator('.field-done')).toBeVisible()
  await expect(sw).toHaveAttribute('aria-checked', String(on))
}

/** 네 곳이 보이는가 — 카드 · 탭 · 화면 · 인상률 칸. 화면 응답에 이름이 있는지도 함께 본다(가리기만 하고 값을 보내면 안 된다) */
async function places(page: Page, softwareId: string) {
  await page.goto('/ko')
  await expect(page.locator('.info-card--seats')).toBeVisible()
  const card = await page.locator('.info-card--forecast').count()
  const sent = (await (await page.request.get('/ko')).text()).includes(LABEL)
  const status = (await page.goto('/ko/finance/forecast'))?.status()
  await page.goto('/ko/costs')
  const tab = await page.locator('nav.tabs').getByRole('link', { name: '내년 예상', exact: true }).count()
  await expect(page.locator('nav.tabs').getByRole('link', { name: '갱신 예정', exact: true })).toBeVisible()
  await page.goto(`/ko/software/${softwareId}`)
  const terms = page.locator('.software-detail__summary dt')
  await expect(terms.filter({ hasText: '월간 비용' })).toBeVisible()
  const raise = await terms.filter({ hasText: '내년 예상 인상률' }).count()
  const detail = (await (await page.request.get(`/ko/software/${softwareId}`)).text()).includes('내년 예상 인상률')
  return { card, sent, status, tab, raise, detail }
}
const SHOWN = { card: 1, sent: true, status: 200, tab: 1, raise: 1, detail: true }
const GONE = { card: 0, sent: false, status: 404, tab: 0, raise: 0, detail: false }

test('내년 예상 비용 숨김 — 비용 조회 계정에는 카드 · 탭 · 화면 · 인상률이 없고 최고 관리자에게만 있다(R-427)', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const sw = await post(page, '/api/account/software', { name: `E2E 예상 비용 ${tag}`, vendor: null, type: 'SAAS', note: null, companyWide: false })
  await post(page, '/api/cost/contracts', {
    cycle: 'ANNUAL', name: `E2E 예상 비용 연간 ${tag}`, vendor: null, currency: 'KRW', amount: '1200000', autoRenew: false, renewDate: null,
    startDate: kstDay({ months: -1 }), endDate: kstDay({ months: 11 }), months: 12, softwareIds: [sw.id],
  })
  const reader = await costReader(browser, page, tag)
  const reason = `E2E 예상 금액 공개 대상 변경 ${tag}`
  try {
    await setForecast(page, true, `${reason} 준비`)
    expect(await places(reader.user, sw.id)).toEqual(SHOWN)

    // 이 줄만 마지막 칸이 스위치이고 앞의 두 칸은 "—" 다
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.goto('/ko/admin/visibility')
    const row = page.locator(`.vis-table tr[data-key="${KEY}"]`)
    await expect(row.locator('td')).toHaveText(['—', '—', '보임'])
    await expect(forecastSwitch(page)).toHaveAccessibleName(`${LABEL} — 관리 권한이 있는 사람`)
    await expect(page.locator('.vis-table .vis-always')).toHaveCount((await page.locator('.vis-table tr[data-key]').count()) - 1)
    await shot(page, 'r427-visibility-before-1280')

    await forecastSwitch(page).click()
    await expect(row).toHaveClass(/admin__dirty/)
    await expect(row.locator('td')).toHaveText(['—', '—', '숨김'])
    await page.goto('/ko/admin/visibility')
    await setForecast(page, false, reason)

    expect(await places(reader.user, sw.id)).toEqual(GONE)
    const { version } = (await (await page.request.get(`/api/account/software/${sw.id}`)).json()) as { version: number }
    expect((await reader.user.request.put(`/api/cost/software/${sw.id}/raise`, { data: { version, expectedRaisePct: '7' } })).status()).toBe(404)
    expect((await reader.user.request.patch(`/api/account/software/${sw.id}`, { data: { version, expectedRaisePct: '7' } })).status()).toBe(404)
    // 다른 칸은 그대로 수정한다
    expect((await reader.user.request.patch(`/api/account/software/${sw.id}`, { data: { version, note: '메모' } })).status()).toBeLessThan(300)
    expect(await places(page, sw.id)).toEqual(SHOWN)

    await page.goto('/ko/admin/log')
    const log = page.locator('.admin__table--log tbody tr').filter({ hasText: reason }).first()
    await expect(log).toContainText('정보 공개 범위')
    await log.locator('summary').click()
    await expect(page.getByText(`${LABEL} · 관리 권한이 있는 사람`).first()).toBeVisible()

    // 390px — 대시보드와 설정 화면에 가로 넘침이 없다
    for (const [who, path] of [[reader.user, '/ko'], [page, '/ko/admin/visibility']] as const) {
      await who.setViewportSize({ width: 390, height: 844 })
      await who.goto(path)
      expect(await overflowsX(who), path).toBe(false)
    }
    // 마지막 열의 스위치가 잘리지 않는다 — 표가 래퍼 너비 안에 들어간다
    const table = page.locator('.vis-table')
    expect(await table.evaluate((t) => t.scrollWidth <= t.parentElement!.clientWidth)).toBe(true)

    await setForecast(page, true, `${reason} 다시 표시`)
    expect(await places(reader.user, sw.id)).toEqual(SHOWN)
  } finally {
    await page.request.post('/api/admin/visibility', { data: { changes: { [KEY]: { general: false, manager: false, reader: true } }, reason: `${reason} 정리` } })
    await reader.cleanup()
  }
  expect(errors).toEqual([])
})
