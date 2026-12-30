import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-336 — 비용·계약의 탭 한 줄(03-decisions 13-393 ② · screens/cost "비용·계약의 탭", 기준 그림 `mockup/dashboard-cost-1230/`).
 * - 최고 관리자 — 사이드바의 비용·계약을 클릭하면 월별 비용. 그 화면에서 탭 하나를 클릭해 일곱 화면에 도달하고, 화면마다 지금 탭은 하나,
 *   사이드바의 비용·계약에 `aria-current`, 화면 안의 두 번째 탭 줄과 예전 "대시보드 › 재무 › 이름" 줄은 없다. 팀별 1인당 비용은 비교 탭.
 *   390px 에서는 탭 줄이 가로로 스크롤되고 지금 탭이 처음부터 보이며, 문서에 가로 넘침이 없다.
 * - 비용 조회(1)만 있는 권한 그룹 — 대시보드 공개 설정(`cost.dashSoftware` · `cost.dashHardware`)은 기본값이 숨김이지만, 조회 권한이 있으면
 *   그 정보가 보이므로(07-permissions "정보 공개 범위") 일곱 탭이 모두 보이고 감가상각도 열린다.
 * - 권한 그룹 없는 사용자 — 사이드바에 비용·계약이 없고 일곱 화면 · 팀별 1인당 비용 모두 404.
 * 출처 IP 는 문서용 예약 대역 192.0.2.50 ~ 69(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

const TABS: [string, RegExp][] = [
  ['월별 비용', /\/ko\/costs$/],
  ['비교', /\/ko\/costs\?tab=compare$/],
  ['계약', /\/ko\/contracts$/],
  ['갱신 예정', /\/ko\/finance\/renewals$/],
  ['미사용 시트', /\/ko\/finance\/idle-seats$/],
  ['감가상각', /\/ko\/finance\/hardware$/],
  ['내년 예상', /\/ko\/finance\/forecast$/],
]
const PATHS = ['/ko/costs', '/ko/costs?tab=compare', '/ko/contracts', '/ko/finance/renewals', '/ko/finance/idle-seats', '/ko/finance/hardware', '/ko/finance/forecast', '/ko/finance/team-cost']

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 탭 줄은 하나, 지금 탭도 하나, 사이드바의 비용·계약이 지금 위치 */
async function here(page: Page, name: string) {
  const tabs = page.locator('nav.tabs')
  await expect(tabs).toHaveCount(1)
  await expect(tabs.locator('[aria-current=page]')).toHaveText([name])
  await expect(page.locator('.side__nav [aria-current=page]')).toHaveText(['비용·계약'])
  await expect(page.locator('.fin-page__crumb')).toHaveCount(0)
}

async function login(browser: Browser, page: Page, tag: string, levels: Record<string, number> | null, slot: 0 | 1) {
  const email = `e2e-r336-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 비용 탭 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  const group = levels ? await post(page, '/api/admin/groups', { id: null, name: `E2E 비용 탭 ${tag}`, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-336' }) : null
  const ip = `192.0.2.${50 + slot * 10 + randomInt(10)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' }, data: { email, password: granted.tempPassword },
  })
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
    if (group) {
      await page.request.post('/api/admin/groups', { data: { id: group.id, name: `E2E 비용 탭 ${tag}`, description: null, levels, memberIds: [], reason: 'e2e R-336 정리' } })
      await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-336 정리' } })
    }
  }
  return { user, cleanup }
}

test('비용·계약의 탭 한 줄 — 메뉴에서 클릭 1회로 일곱 화면, 화면마다 지금 탭 하나(R-336)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko')
  await page.locator('.side__nav').getByRole('link', { name: '비용·계약' }).click()
  await expect(page).toHaveURL(TABS[0][1])
  await here(page, '월별 비용')
  await expect(page.locator('nav.tabs a')).toHaveText(TABS.map(([n]) => n))

  for (const [name, url] of TABS) {
    await page.goto('/ko/costs')
    await page.locator('nav.tabs').getByRole('link', { name, exact: true }).click()
    await expect(page).toHaveURL(url)
    await here(page, name)
    if (name === '비교' || name === '미사용 시트' || name === '감가상각') await shot(page, `r336-${name === '비교' ? 'compare' : name === '미사용 시트' ? 'idle' : 'hardware'}-1280`)
  }

  // 팀별 1인당 비용은 비교 탭의 하위 화면 — 탭 줄은 비교, 상단 경로의 끝은 이 화면 제목
  await page.goto('/ko/finance/team-cost')
  await here(page, '비교')
  await expect(page.locator('.top__crumb')).toHaveText(/비용·계약\s*›\s*팀별 1인당 소프트웨어 월간 비용/)

  // 390px — 탭 줄만 가로로 스크롤되고, 지금 탭이 처음부터 보인다
  await page.setViewportSize({ width: 390, height: 844 })
  for (const [path, name] of [['/ko/costs?tab=compare', '비교'], ['/ko/finance/forecast', '내년 예상']] as const) {
    await page.goto(path)
    const nav = page.locator('nav.tabs')
    const now = nav.locator('[aria-current=page]')
    await expect(now).toHaveText(name)
    // 한 줄이고(모든 탭의 위쪽이 같다), 지금 탭 전체가 탭 줄 안에 보인다(r204 와 같은 판정)
    const tops = await nav.locator('a').evaluateAll((as) => as.map((a) => Math.round(a.getBoundingClientRect().top)))
    expect(new Set(tops).size, `탭 위치 ${tops.join(',')}`).toBe(1)
    await expect.poll(async () => {
      const [b, c] = await Promise.all([nav.boundingBox(), now.boundingBox()])
      return c!.x >= b!.x - 0.5 && c!.x + c!.width <= b!.x + b!.width + 0.5
    }).toBe(true)
    expect(await overflowsX(page), `${path} 390px 문서 폭 = 화면 폭`).toBe(false)
    if (name === '비교') await shot(page, 'r336-compare-390')
  }
  expect(errors).toEqual([])
})

test('권한별 탭 — 비용 조회만 있는 그룹은 일곱 탭, 권한 그룹 없는 사용자는 메뉴도 화면도 없다(R-336)', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const tag = uniqueTag(5)
  const viewer = await login(browser, page, `${tag}v`, { cost: 1 }, 0)
  try {
    await viewer.user.goto('/ko/costs')
    await expect(viewer.user.locator('nav.tabs a')).toHaveText(TABS.map(([n]) => n))
    expect((await viewer.user.goto('/ko/finance/hardware'))?.status()).toBe(200)
    await expect(viewer.user.locator('nav.tabs [aria-current=page]')).toHaveText(['감가상각'])
  } finally {
    await viewer.cleanup()
  }
  const plain = await login(browser, page, `${tag}p`, null, 1)
  try {
    await plain.user.goto('/ko')
    await expect(plain.user.locator('.side__nav').getByRole('link', { name: '비용·계약' })).toHaveCount(0)
    for (const path of PATHS) expect([path, (await plain.user.goto(path))?.status()]).toEqual([path, 404])
  } finally {
    await plain.cleanup()
  }
})
