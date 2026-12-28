import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { kstDay, overflowsX, setPlanSeats, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-155 — 소프트웨어 상세 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/SoftwareDetailInfo.png`).
 * - 최고 관리자 — 이 테스트가 만든 소프트웨어 하나(단가 플랜 둘: "비즈니스" 상한 6시트에 7명(1시트 초과) · "기본" 상한 4시트에 1명,
 *   직무 둘(개발자 5 · 디자이너 2)과 직무 없는 1명, 연 계약 하나 · 40일 뒤 갱신)의 요약 카드 다섯 · 플랜 요약 카드 · 직무별 막대를 본다.
 *   밝은 · 어두운 × 1280 · 390px 에서 가로 넘침 없음.
 * - 값이 적을 때 — 플랜 · 계약 · 계정이 없는 소프트웨어는 그래프 없이 숫자 · 안내 줄만.
 * - 권한 그룹 없는 사용자 — 금액이 공개 범위 밖이면 금액 카드가 함께 빠지고, 직무별 막대(계정 관리 권한)도 없다.
 * 사용자는 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 둔다. 출처 IP 는 문서용 예약 대역 192.0.2.200 ~ 249
 * (다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com 이다. 캡처는 `SHOT_DIR` 이 있을 때만.
 */
const BASE = 'http://localhost:3000'

async function post<T>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

const shot = async (page: Page, name: string) => {
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/${name}.png`, fullPage: true })
}

async function role(page: Page, name: string): Promise<string> {
  expect((await page.request.post('/api/directory/job-roles', { data: { name, cia: { c: 1, i: 1, a: 1 } } })).status()).toBe(201)
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  return roles.find((r) => r.name === name)!.id
}

async function seed(page: Page, tag: string) {
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 협업 도구 ${tag}`, vendor: '예시 벤더', type: 'SAAS', note: null })
  // 넘는 할당은 막히므로(13-223) 상한 없이 할당을 마친 뒤 상한을 줄인다(03-flows 10 — 상한을 줄인 경우)
  const biz = await post<{ id: string }>(page, '/api/account/plans', { softwareId: sw.id, name: '비즈니스', seatTotal: null, unitPrice: '36000', unitPriceMonths: 1, currency: 'KRW', order: 1 })
  const basic = await post<{ id: string }>(page, '/api/account/plans', { softwareId: sw.id, name: '기본', seatTotal: 4, unitPrice: '36000', unitPriceMonths: 1, currency: 'KRW', order: 2 })
  const dev = await role(page, `예시 개발자 ${tag}`)
  const des = await role(page, `예시 디자이너 ${tag}`)
  const people: { job: string | null; plan: string }[] = [
    ...Array.from({ length: 4 }, () => ({ job: dev, plan: biz.id })),
    { job: dev, plan: basic.id },
    { job: des, plan: biz.id }, { job: des, plan: biz.id },
    { job: null, plan: biz.id },
  ]
  for (const [n, p] of people.entries()) {
    const person = await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r155-${tag}-${n}@example.com`, name: `예시 사용자 ${tag}-${n}`, orgId: null, jobRoleId: p.job })
    await post(page, '/api/account/accounts', { softwareId: sw.id, planId: p.plan, personId: person.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r155-${tag}-${n}` })
  }
  await setPlanSeats(page, sw.id, biz.id, 6)
  const y = Number(kstDay().slice(0, 4))
  await post(page, '/api/cost/contracts', {
    name: `예시 협업 도구 계약 ${tag}`, vendor: '예시 벤더', cycle: 'ANNUAL', amount: '4320000', currency: 'KRW',
    startDate: `${y - 1}-01-01`, endDate: kstDay({ days: 40 }), renewDate: kstDay({ days: 40 }), autoRenew: false, softwareIds: [sw.id],
  })
  return { sw: sw.id, biz: biz.id }
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r155-user-${tag}@example.com`
  const { id } = await post<{ id: string }>(page, '/api/directory/people', { email, name: `E2E 상세 열람 ${tag}`, orgId: null, jobRoleId: null })
  const { tempPassword } = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: id })
  expect(tempPassword).toBeTruthy()
  const ip = `192.0.2.${200 + randomInt(50)}`
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' }, data: { email, password: tempPassword },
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

/** 요약 카드 하나 — 이름(dt)으로 찾는다 */
const kpi = (page: Page, name: string) => page.locator('.software-detail__summary > div').filter({ has: page.locator('dt', { hasText: name }) })
const showDay = (d: string) => d.replaceAll('-', '/')

test('소프트웨어 상세 — 요약 카드 다섯 · 플랜 요약 카드 · 직무별 막대, 밝은 · 어두운 × 1280 · 390px (R-155)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const ids = await seed(page, tag)
  const url = `/ko/software/${ids.sw}`

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(url)
  // 이용자 / 시트 — 8 / 10, 게이지 80%(13-251 — 칸 격자를 없앰), 넘긴 시트는 붉은 글자
  const seats = kpi(page, '이용자 / 시트')
  await expect(seats.locator('.sd-kpi__big')).toHaveText('8 / 10')
  await expect(seats.getByRole('img')).toHaveAttribute('aria-label', '시트 10개 가운데 8개 사용, 1시트 초과')
  await expect(seats.locator('.seat__bar > span')).toHaveAttribute('style', /width: ?80%/)
  const red = await seats.locator('.sd-kpi__sub').evaluate((el) => getComputedStyle(el).color)
  expect(red).toBe('rgb(181, 57, 43)')
  await expect(seats.locator('.sd-kpi__big a')).toHaveCSS('color', red)
  await expect(seats.locator('.sd-kpi__sub')).toHaveText('1시트 초과')
  await expect(seats.locator('.sd-kpi__sub')).toHaveCSS('color', red)
  // 월간 비용 — 플랜별 막대(단가 플랜 둘), 막대 글과 범례가 같은 값
  const month = kpi(page, '월간 비용')
  await expect(month.locator('.sd-kpi__big')).toHaveText(/^₩[1-9][\d,]*$/)
  const bar = month.getByRole('img')
  await expect(bar).toHaveAttribute('aria-label', /^이번 달 월간 비용 구성 — 비즈니스 ₩[\d,]+, 기본 ₩[\d,]+/)
  await expect(month.locator('.sw-legend li').first()).toContainText('비즈니스')
  await expect(month).toContainText('플랜 2개')
  // 가장 이른 갱신 — 날짜 · 계약 기간 진행 막대 · 남은 날
  const renew = kpi(page, '가장 이른 갱신')
  await expect(renew.locator('.sd-kpi__big')).toHaveText(showDay(kstDay({ days: 40 })))
  await expect(renew.getByRole('img')).toHaveAttribute('aria-label', new RegExp(`^계약 기간 ${Number(kstDay().slice(0, 4)) - 1}/01/01 ~ .* 가운데 \\d+% 지남$`))
  await expect(renew).toContainText('40일')
  await expect(kpi(page, '계약').locator('.sd-kpi__big')).toHaveText('1 건')

  // 플랜 요약 — 줄마다 카드, 넘긴 플랜은 끝까지 채운 --u4 게이지 · "1시트 초과"(상한 숫자는 적지 않는다, 13-193 ①)
  const rows = page.locator('.plan-summary tbody tr')
  await expect(rows).toHaveCount(2)
  const bizRow = rows.filter({ hasText: '비즈니스' })
  await expect(bizRow.locator('.seat__bar > span')).toHaveClass('u4')
  await expect(bizRow.locator('.seat__bar > span')).toHaveAttribute('style', /width: ?100%/)
  await expect(bizRow.locator('.sw-grid')).toHaveCount(0)
  await expect(bizRow).toContainText('사용 7시트')
  await expect(bizRow).toContainText('1시트 초과')
  const basicRow = rows.filter({ hasText: '기본' })
  await expect(basicRow.locator('.seat__bar')).toHaveCount(1)
  await expect(basicRow).toContainText('미사용 3시트')
  // 두 카드가 한 줄(1280px)
  const [a, b] = await Promise.all([bizRow.boundingBox(), basicRow.boundingBox()])
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(2)

  // 직무별 막대 — 개발자 5 · 디자이너 2 · 직무 없음 1
  const jobs = page.getByRole('region', { name: '계정 8개 · 직무별' })
  await expect(jobs.getByRole('img')).toHaveAttribute('aria-label', `직무별 계정 수 — 예시 개발자 ${tag} 5, 예시 디자이너 ${tag} 2, 직무 없음 1`)
  await expect(jobs).toContainText('직무로 선택할 수 없는 계정 1건')
  await shot(page, 'r155-detail-light-1280')

  // 플랜 이름을 누르면 아래 목록이 그 플랜으로 좁혀진다(13-64) — 직무 막대도 같은 목록을 센다
  await bizRow.getByRole('link', { name: '비즈니스' }).click()
  await expect(page).toHaveURL(new RegExp(`plan=${ids.biz}`))
  await expect(page.getByRole('region', { name: '계정 7개 · 직무별' })).toBeVisible()

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
      if (theme === 'dark') {
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (!(theme === 'light' && width === 1280)) await shot(page, `r155-detail-${theme}-${width}`)
    }
  }
  expect(errors).toEqual([])
})

test('값이 적을 때 — 플랜 · 계약 · 계정이 없으면 그래프 없이 숫자와 안내 줄만(R-155)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 빈 도구 ${tag}`, vendor: null, type: 'PACKAGE', note: null })
  for (const [theme, width] of [['light', 1280], ['light', 390], ['dark', 1280], ['dark', 390]] as const) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto(`/ko/software/${sw.id}`)
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    await expect(kpi(page, '월간 비용').locator('.sd-kpi__big')).toHaveText(/^(—|₩0)$/)
    await expect(kpi(page, '가장 이른 갱신').locator('.sd-kpi__big')).toHaveText('—')
    await expect(kpi(page, '계약').locator('.sd-kpi__big')).toHaveText('0 건')
    // 그릴 값이 없으면 그래프가 없다(README 공통 판단 2)
    await expect(page.locator('.software-detail__summary [role=img]')).toHaveCount(0)
    await expect(page.locator('.sd-jobs')).toHaveCount(0)
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r155-detail-sparse-${theme}-${width}`)
  }
  expect(errors).toEqual([])
})

test('권한 그룹 없는 사용자 — 금액 카드는 공개 범위 하나로 함께 빠지고, 직무별 막대도 없다(R-155)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(5)
  const ids = await seed(page, tag)
  const { ctx, user } = await plainUser(browser, page, tag)
  try {
    await user.goto(`/ko/software/${ids.sw}`)
    await expect(user.getByRole('heading', { name: new RegExp(`예시 협업 도구 ${tag}`) })).toBeVisible()
    await expect(user.locator('.sd-jobs')).toHaveCount(0)
    // 월간 비용 · 가장 이른 갱신 · 인상률은 같은 판정 하나(13-227) — 함께 보이거나 함께 빠진다
    const money = await kpi(user, '월간 비용').count()
    expect(await kpi(user, '가장 이른 갱신').count()).toBe(money)
    await shot(user, 'r155-detail-plain-user')
  } finally {
    await ctx.close()
  }
})
