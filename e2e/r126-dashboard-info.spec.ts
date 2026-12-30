import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { kstDay, overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-126 — 대시보드 인포그래픽형(03-decisions 13-226, 기준 그림 `mockup/dashboard-info-1210/`).
 * - 테스트 계정(최고 관리자) — 카드 다섯(하드웨어 자산 · 월간 비용 · 시트 사용 · 내년 예상 · 갱신 일정), 밝은 · 어두운 × 1280 · 390px 에서 가로 넘침 없음.
 * - 권한 그룹 없는 사용자 — 비용 카드가 없고 하드웨어 자산 카드가 줄 전체를 쓴다(디자인 회신 2026/12/10 "빈 칸을 남기지 않는다").
 * 사용자는 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 두고 찍지 않는다(r125 와 같은 길). 출처 IP 는 문서용 예약 대역
 * 198.51.100.150 ~ 199(다른 테스트와 겹치지 않음). 이름은 지어낸 값이다.
 * - 예시 데이터(리뷰 176 지적 1) — 공용 테스트 DB 가 비어 있어도 그래프가 채워지도록 테스트가 먼저 만든다: 팀 하나, 시트 상한이 있는 단가 플랜
 *   둘(20석 · 8석)과 계정 일곱, 지난 해에 걸쳐 앞으로 12개월 안에 끝나는 연간 계약 다섯, 하드웨어 자산 여덟(넷은 사용 중, 하나는 반납 뒤).
 */
const BASE = 'http://localhost:3000'

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 값이 많을 때의 예시 데이터 — 시트 격자 · 12개월 막대 · 갱신 타임라인 · 도넛이 모두 그려지게 한다 */
async function seed(page: Page, tag: string) {
  const team = await post<{ id: string }>(page, '/api/directory/orgs', { parentId: null, name: `E2E 인포 팀 ${tag}` })
  const people: { id: string }[] = []
  for (let i = 0; i < 7; i++) {
    people.push(await post<{ id: string }>(page, '/api/directory/people', {
      email: `e2e-r126-seed-${tag}-${i}@example.com`, name: `인포 ${tag} ${i}`, orgId: team.id, jobRoleId: null,
    }))
  }
  const plans: [string, number, number, string][] = [['협업 도구', 20, 5, '15000'], ['디자인 도구', 8, 2, '42000']]
  let n = 0
  for (const [name, seats, used, price] of plans) {
    const sw = await post<{ id: string }>(page, '/api/account/software', { name: `E2E ${name} ${tag}`, vendor: null, type: 'SAAS', note: null })
    const plan = await post<{ id: string }>(page, '/api/account/plans', {
      softwareId: sw.id, name: '팀', seatTotal: seats, unitPrice: price, unitPriceMonths: 1, currency: 'KRW', order: 1,
    })
    for (let i = 0; i < used; i++, n++) {
      await post(page, '/api/account/accounts', {
        softwareId: sw.id, planId: plan.id, personId: people[n].id, isAdmin: false, consumesSeat: true, isShared: false,
        sharedAccountResponsibleId: null, loginId: `r126-${tag}-${n}`,
      })
    }
  }
  // 연간 계약 다섯 — 지난 1년에 걸쳐 시작하고 앞으로 12개월 안 서로 다른 달에 끝난다
  const ends = [20, 75, 140, 220, 300]
  for (const [i, days] of ends.entries()) {
    const sw = await post<{ id: string }>(page, '/api/account/software', { name: `E2E 계약 대상 ${tag} ${i}`, vendor: null, type: 'SAAS', note: null })
    await post(page, '/api/cost/contracts', {
      name: `E2E 인포 연간 ${tag} ${i}`, vendor: null, cycle: 'ANNUAL', amount: String(2_400_000 + i * 1_200_000), currency: 'KRW',
      startDate: kstDay({ days: days - 365 }), endDate: kstDay({ days }), renewDate: null, autoRenew: false, softwareIds: [sw.id],
    })
  }
  // 하드웨어 자산 여덟 — 넷은 사용 중, 하나는 반납 뒤(초기화 필요), 나머지는 재고
  for (let i = 0; i < 8; i++) {
    const a = await post<{ id: string }>(page, '/api/lifecycle/assets', {
      name: `E2E 인포 노트북 ${tag} ${i}`, classId: null, serial: null, attrs: {}, model: null,
      osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    if (i < 5) await post(page, `/api/lifecycle/assets/${a.id}/action`, { action: 'ASSIGN', holderId: people[i].id })
    if (i === 4) await post(page, `/api/lifecycle/assets/${a.id}/action`, { action: 'RETURN' })
  }
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r126-${tag}@example.com`
  const person = await page.request.post('/api/directory/people', { data: { email, name: `E2E 대시보드 ${tag}`, orgId: null, jobRoleId: null } })
  expect(person.status()).toBeLessThan(300)
  const { id } = (await person.json()) as { id: string }
  const grant = await page.request.post('/api/admin/accounts', { data: { personId: id } })
  const { tempPassword } = (await grant.json()) as { tempPassword: string | null }
  expect(tempPassword).toBeTruthy()
  const ip = `198.51.100.${150 + randomInt(50)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user }
}

// 월간 비용이 맨 앞 전체 너비(리뷰 R-337, 13-393 ①)
const TITLES = ['월간 비용', '하드웨어 자산', '시트 사용', '내년 소프트웨어 예상 비용', '앞으로 12개월 갱신 일정']

test('인포그래픽 카드 — 최고 관리자는 다섯, 밝은 · 어두운 × 1280 · 390px 에서 넘침 없음(R-126)', async ({ page }) => {
  const errors = watchErrors(page)
  await seed(page, uniqueTag(6))
  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 900 })
      await page.goto('/ko')
      await page.evaluate((t) => { document.documentElement.dataset.theme = t }, theme)
      await expect(page.locator('.dash__figures .info-card__title')).toHaveText(TITLES)
      // 예시 데이터가 있으므로 그래프가 그려진다 — 시트 격자 · 12개월 막대 · 갱신 타임라인 · 도넛
      await expect(page.getByRole('region', { name: '시트 사용' }).getByRole('img', { name: /^사용 \d+시트, 미사용 \d+시트$/ })).toHaveCount(1)
      await expect(page.getByRole('region', { name: '월간 비용', exact: true }).getByRole('region', { name: /^\d{4}\/\d\d부터 \d{4}\/\d\d까지 달마다 월간 비용$/ })).toHaveCount(1)
      await expect(page.getByRole('region', { name: '앞으로 12개월 갱신 일정' }).locator('.info-card__empty')).toHaveCount(0)
      await expect(page.getByRole('region', { name: '하드웨어 자산' }).locator('.hw-donut__ring')).toHaveCount(1)
      expect(await overflowsX(page), `${theme} ${width}`).toBe(false)
      await shot(page, `r126-dashboard-${theme}-${width}`)
    }
  }
  expect(errors).toEqual([])
})

test('인포그래픽 카드 — 권한 그룹 없는 사용자는 하드웨어 자산 카드 하나가 줄 전체(R-126)', async ({ page, browser }) => {
  const { ctx, user } = await plainUser(browser, page, uniqueTag(6))
  try {
    for (const width of [1280, 390]) {
      await user.setViewportSize({ width, height: 900 })
      await user.goto('/ko')
      await expect(user.locator('.dash__figures .info-card__title')).toHaveText(['하드웨어 자산'])
      const card = (await user.locator('.info-card--hardware').boundingBox())!
      const grid = (await user.locator('.dash__figures').boundingBox())!
      expect(Math.abs(card.width - grid.width)).toBeLessThan(1)
      expect(await overflowsX(user)).toBe(false)
      await shot(user, `r126-dashboard-nocost-light-${width}`)
    }
  } finally {
    await ctx.close()
  }
})
