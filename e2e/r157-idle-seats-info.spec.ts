import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-157 — 소프트웨어 미사용 시트 비용 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/IdleSeatsInfo.png`).
 * - 최고 관리자 — 이 테스트가 만든 단가 플랜 둘(예시 회의 도구: 상한 4 · 사용 1, 지난 3달 기록이 있어 4개월째 · 정리 권고 / 예시 메신저: 상한 6 · 사용 4)로
 *   위 카드 둘(미사용 비용 누계 · 이번 달 미사용 비용과 지난달), 플랜 카드(시트 격자 · 사용 · 미사용 · 상한 · 누계 · 정리 권고 · 누르면 그 플랜)를 본다.
 *   밝은 · 어두운 × 1280 · 390px. 이 화면은 기간이 "최근 n개월" 뿐이라 공용 테스트 DB 의 다른 플랜도 함께 보인다 — 이 테스트의 카드만 단언한다.
 * - 비용 조회(1)만 있는 권한 그룹 — 같은 카드가 보인다(금액 공개 기본값 `cost.amount` 는 cost 조회에 보임, 07-permissions).
 * - 권한 그룹 없는 사용자 — 404.
 * 지난달 기록은 r147 과 같이 서버와 같은 `.env` 의 DATABASE_URL 로 테스트 데이터만 넣는다. 출처 IP 는 문서용 예약 대역 198.51.100.50 ~ 89(다른 테스트와 겹치지 않음).
 * 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function plan(page: Page, tag: string, name: string, cap: number, used: number, unit: string) {
  const team = await post(page, '/api/directory/orgs', { parentId: null, name: `예시 ${name}팀 ${tag}` })
  const sw = await post(page, '/api/account/software', { name: `예시 ${name} ${tag}`, vendor: null, type: 'SAAS', note: null })
  const p = await post(page, '/api/account/plans', { softwareId: sw.id, name: '기본', seatTotal: cap, unitPrice: unit, unitPriceMonths: 1, currency: 'KRW', order: 1 })
  for (let i = 0; i < used; i++) {
    const who = await post(page, '/api/directory/people', { email: `e2e-r157-${tag}-${name.length}${i}@example.com`, name: `예시 ${name} 사용자 ${tag} ${i}`, orgId: team.id, jobRoleId: null })
    await post(page, '/api/account/accounts', {
      softwareId: sw.id, planId: p.id, personId: who.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r157-${tag}-${name.length}${i}`,
    })
  }
  return { sw: sw.id, plan: p.id, label: `예시 ${name} ${tag} · 기본` }
}

/** 지난 n달 기록 — 테스트가 만든 플랜에만 */
async function history(sw: string, planId: string, months: number, cap: number, used: number, unit: string) {
  const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })
  try {
    const now = new Date(Date.now() + 9 * 3600_000)
    for (let k = 1; k <= months; k++) {
      const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - k, 1))
      const period = `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`
      await db.planSeatMonth.create({ data: { planId, softwareId: sw, period, seatCap: cap, seatsUsed: used, unitPrice: unit as never, unitPriceMonths: 1, currency: 'KRW' } })
    }
  } finally {
    await db.$disconnect()
  }
}

async function login(browser: Browser, page: Page, tag: string, levels: Record<string, number> | null, slot: 0 | 1) {
  const email = `e2e-r157-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 미사용 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  const group = levels ? await post(page, '/api/admin/groups', { id: null, name: `E2E 미사용 열람 ${tag}`, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-157' }) : null
  // 로그인마다 다른 주소 묶음 — 한 테스트 안 두 번의 로그인이 같은 속도 제한 버킷에 들지 않는다
  const ip = `198.51.100.${50 + slot * 20 + randomInt(20)}`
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
      await page.request.post('/api/admin/groups', { data: { id: group.id, name: `E2E 미사용 열람 ${tag}`, description: null, levels, memberIds: [], reason: 'e2e R-157 정리' } })
      await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-157 정리' } })
    }
  }
  return { user, cleanup }
}

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const planCard = (page: Page, label: string) => page.locator('.idle-plan').filter({ has: page.locator('.idle-plan__name', { hasText: label }) })

async function checkCards(page: Page, a: Awaited<ReturnType<typeof plan>>, b: Awaited<ReturnType<typeof plan>>) {
  await expect(card(page, '미사용 비용 누계').locator('.info-card__big')).toHaveText(/^₩[1-9][\d,]*$/)
  await expect(card(page, '미사용 비용 누계').locator('.sw-figures__sub')).toHaveText(/^최근 12개월 · 플랜 \d+개$/)
  await expect(card(page, '미사용 비용 누계').getByRole('img')).toHaveAttribute('aria-label', /^미사용 비용 누계 구성 — .+ ₩[\d,]+/)
  await expect(card(page, '이번 달 미사용 비용').locator('.info-card__big')).toHaveText(/^₩[1-9][\d,]*$/)
  // 지난달은 예시 회의 도구의 기록이 있어 늘 있다
  await expect(card(page, '이번 달 미사용 비용').locator('.sw-figures__sub')).toHaveText(/^\d{4}\/\d{2} · 지난달 ₩[\d,]+$/)
  // 위 카드에 시트 수 · 시트 격자는 두지 않는다(13-208) — 플랜 이름에 "n시트" 가 든 다른 테스트 데이터가 있어 격자 · 보조 줄로 본다
  await expect(page.locator('.idle-figs .seat__bar')).toHaveCount(0)

  const ca = planCard(page, a.label)
  await expect(ca).toHaveCount(1)
  await expect(ca).toHaveAttribute('href', `/ko/software/${a.sw}?plan=${a.plan}`)
  await expect(ca.getByRole('img')).toHaveAttribute('aria-label', '시트 4개 가운데 1개 사용')
  // 게이지(13-251 — 칸 격자를 없앰) 1/4 = 25%
  await expect(ca.locator('.seat__bar > span')).toHaveAttribute('style', /width: ?25%/)
  await expect(ca.locator('.idle-plan__line')).toHaveText('사용 1 · 미사용 3 · 상한 4')
  await expect(ca.locator('.idle-plan__sub')).toContainText('4개월째')
  await expect(ca.locator('.idle-plan__sub .tag--warn')).toHaveText('정리 권고')
  // 누계 = 빈 3시트 × ₩12,000 × 4달
  await expect(ca.locator('.idle-plan__sum b')).toHaveText('₩144,000')

  const cb = planCard(page, b.label)
  await expect(cb.locator('.idle-plan__line')).toHaveText('사용 4 · 미사용 2 · 상한 6')
  await expect(cb.locator('.idle-plan__sub .tag')).toHaveCount(0)
  await expect(cb.locator('.idle-plan__sum b')).toHaveText('₩16,000')
}

test('미사용 시트 비용 — 위 카드 둘 · 플랜 카드(시트 격자 · 정리 권고), 밝은 · 어두운 × 1280 · 390px (R-157)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const a = await plan(page, tag, '회의 도구', 4, 1, '12000')
  await history(a.sw, a.plan, 3, 4, 1, '12000')
  const b = await plan(page, tag, '메신저', 6, 4, '8000')

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto('/ko/finance/idle-seats')
  await checkCards(page, a, b)
  // 그래프 아래 이번 달 목록은 뺐다(13-247, R-185) — 표 줄과 정리 권고 태그는 표에
  const rowA = page.locator('.fin-page__table tbody tr').filter({ hasText: a.label })
  await expect(rowA.locator('th .tag--warn')).toHaveText('정리 권고')
  await planCard(page, a.label).click()
  await expect(page).toHaveURL(new RegExp(`/ko/software/${a.sw}\\?plan=${a.plan}$`))

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto('/ko/finance/idle-seats')
      if (theme === 'dark') {
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      await shot(page, `r157-idle-${theme}-${width}`)
      if (theme === 'light') await planCard(page, a.label).locator('xpath=ancestor::section[1]').screenshot({ path: `${process.env.SHOT_DIR ?? '/tmp'}/r157-idle-plans-${width}.png` })
    }
  }
  expect(errors).toEqual([])
})

test('권한 — 비용 조회 그룹은 같은 카드, 권한 그룹 없는 사용자는 404 (R-157)', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const tag = uniqueTag(5)
  const a = await plan(page, tag, '회의 도구', 4, 1, '12000')
  await history(a.sw, a.plan, 3, 4, 1, '12000')
  const b = await plan(page, tag, '메신저', 6, 4, '8000')
  const viewer = await login(browser, page, `${tag}v`, { cost: 1 }, 0)
  try {
    await viewer.user.setViewportSize({ width: 1280, height: 1000 })
    await viewer.user.goto('/ko/finance/idle-seats')
    await checkCards(viewer.user, a, b)
  } finally {
    await viewer.cleanup()
  }
  const plain = await login(browser, page, `${tag}p`, null, 1)
  try {
    expect((await plain.user.goto('/ko/finance/idle-seats'))?.status()).toBe(404)
  } finally {
    await plain.cleanup()
  }
})
