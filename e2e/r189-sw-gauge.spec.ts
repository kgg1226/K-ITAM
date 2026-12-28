import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, setPlanSeats, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-189 — 소프트웨어 현황 목록형 · 행으로 할당 열기 · 칸 · 점 그림을 앱 전체에서 게이지로(03-decisions 13-251,
 * `docs/design/mockup/sw-list-1217/README.md` v1.2, design-system "좌석 사용률 막대").
 * - 최고 관리자 — 행 빈 곳을 누르면 할당 영역이 열리고 같은 행을 다시 누르면 닫힌다. 이름 버튼에 Enter 도 같다. 영역 머리 "상세 보기 →".
 *   행 안의 다른 링크(이용자 수)는 제 링크로 간다. 게이지 너비가 사용률과 맞고(넘긴 줄은 100% · u4), 상한 없는 줄은 막대가 없다.
 * - 권한 그룹 없는 사용자 — 행을 누르면 소프트웨어 상세로 간다.
 * - 같은 꼴 — 대시보드 "시트 사용" 은 8px 게이지(칸 · "칸 하나" 줄 없음), 임직원 재직 상태는 쌓인 게이지, 보유 자산은 숫자만,
 *   자산 상세 보안 등급은 게이지.
 * 사용자는 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 둔다. 출처 IP 는 문서용 예약 대역 198.51.100.130 ~ 139.
 * 이름은 지어낸 값, 메일은 example.com. 캡처는 `SHOT_DIR` 이 있을 때만(docs/review/captures/r189/).
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

async function shot(page: Page, name: string, el?: ReturnType<Page['locator']>) {
  if (!process.env.SHOT_DIR) return
  const path = `${process.env.SHOT_DIR}/${name}.png`
  if (el) await el.screenshot({ path })
  else await page.screenshot({ path, fullPage: true })
}

/** 상한 5에 3명(60%) · 상한 2에 3명(1시트 초과) · 상한 없는 플랜에 1명 */
async function seed(page: Page, tag: string) {
  const sw = await post(page, '/api/account/software', { name: `예시 디자인 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const plan = await post(page, '/api/account/plans', { softwareId: sw.id, name: '팀', seatTotal: 5, unitPrice: null, currency: null, order: 1 })
  const wiki = await post(page, '/api/account/software', { name: `예시 사내 위키 ${tag}`, vendor: null, type: 'INTERNAL', note: null })
  const open = await post(page, '/api/account/plans', { softwareId: wiki.id, name: '전사', seatTotal: null, unitPrice: null, currency: null, order: 1 })
  const chat = await post(page, '/api/account/software', { name: `예시 협업 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const small = await post(page, '/api/account/plans', { softwareId: chat.id, name: '소규모', seatTotal: null, unitPrice: null, currency: null, order: 1 })
  for (let n = 1; n <= 3; n++) {
    const p = await post(page, '/api/directory/people', { email: `e2e-r189-${tag}-${n}@example.com`, name: `예시 이용자 ${tag}-${n}`, orgId: null, jobRoleId: null })
    await post(page, '/api/account/accounts', { softwareId: sw.id, planId: plan.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r189-${tag}-${n}` })
    await post(page, '/api/account/accounts', { softwareId: chat.id, planId: small.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r189c-${tag}-${n}` })
    if (n === 1) await post(page, '/api/account/accounts', { softwareId: wiki.id, planId: open.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r189w-${tag}` })
  }
  // 넘는 할당은 막히므로(13-223) 상한 없이 할당한 뒤 상한을 2로 줄인다
  await setPlanSeats(page, chat.id, small.id, 2)
  return { sw: sw.id, wiki: wiki.id, chat: chat.id }
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r189-user-${tag}@example.com`
  const { id } = await post(page, '/api/directory/people', { email, name: `E2E 게이지 열람 ${tag}`, orgId: null, jobRoleId: null })
  const { tempPassword } = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: id })
  expect(tempPassword).toBeTruthy()
  const ip = `198.51.100.${130 + randomInt(10)}`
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

const width = (el: ReturnType<Page['locator']>) => el.evaluate((n) => Number.parseFloat((n as HTMLElement).style.width))

test('소프트웨어 현황 — 목록 하나, 행 · 이름 버튼으로 할당 영역 여닫기, 게이지 (R-189)', async ({ page }) => {
  test.setTimeout(150_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const ids = await seed(page, tag)
  const url = `/ko/software?q=${encodeURIComponent(tag)}`
  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(url)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })

  // 카드 보기 · 전환 · "할당" 버튼 열이 없다
  await expect(page.locator('.sw-cards, .sw-card')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '보기' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: '할당', exact: true })).toHaveCount(0)
  await expect(page.locator('.software__table thead th')).toHaveCount(5)

  const rows = page.locator('.software__table tbody tr')
  const design = rows.filter({ hasText: `예시 디자인 도구 ${tag}` })
  const chat = rows.filter({ hasText: `예시 협업 도구 ${tag}` })
  const wiki = rows.filter({ hasText: `예시 사내 위키 ${tag}` })
  // 게이지 — 96px, 너비 = 사용률, 넘기면 100% · u4 + 붉은 "n시트 초과", 상한 없으면 막대 없이 "n / 무제한"
  await expect(design.locator('.seat__bar')).toHaveCSS('width', '96px')
  expect(await width(design.locator('.seat__bar > span'))).toBeCloseTo(60, 1)
  await expect(design.locator('.seat__bar > span')).toHaveClass('u1')
  expect(await width(chat.locator('.seat__bar > span'))).toBe(100)
  await expect(chat.locator('.seat__bar > span')).toHaveClass('u4')
  await expect(chat.locator('.seat__over')).toHaveText('1시트 초과')
  await expect(chat.locator('.seat__over')).toHaveCSS('color', 'rgb(181, 57, 43)')
  await expect(wiki).toContainText('1 / 무제한')
  await expect(wiki.locator('.seat__bar')).toHaveCount(0)

  // 행 빈 곳(플랜 칸)을 누르면 영역이 열린다 — 이름은 aria-expanded 버튼
  const name = design.getByRole('button', { name: `예시 디자인 도구 ${tag}` })
  await expect(name).toHaveAttribute('aria-expanded', 'false')
  await design.locator('.software__plan').click()
  await expect(page).toHaveURL(new RegExp(`assign=${ids.sw}`))
  const panel = page.getByRole('complementary', { name: '할당 영역' })
  await expect(panel).toBeVisible()
  await expect(design).toHaveClass(/is-current/)
  await expect(name).toHaveAttribute('aria-expanded', 'true')
  await expect(name).toHaveAttribute('aria-controls', 'assign-panel')
  await expect(design).toHaveCSS('cursor', 'pointer')
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r189-software-light-1280')
  // 같은 행을 다시 누르면 닫힌다
  await design.locator('.software__plan').click()
  await expect(page).not.toHaveURL(/assign=/)
  await expect(panel).toHaveCount(0)
  // 키보드 — 이름 버튼에 Enter 로 연다
  await name.focus()
  await page.keyboard.press('Enter')
  await expect(page).toHaveURL(new RegExp(`assign=${ids.sw}`))
  await expect(panel).toBeVisible()
  // 다른 행의 이름을 누르면 그 소프트웨어로 바뀐다
  await chat.getByRole('button', { name: `예시 협업 도구 ${tag}` }).click()
  await expect(page).toHaveURL(new RegExp(`assign=${ids.chat}`))
  // 행 안 다른 링크(이용자 수)는 제 링크로 간다
  await page.goto(url)
  await design.locator('.seat__count a').click()
  await expect(page).toHaveURL(new RegExp(`/ko/accounts\\?.*softwareId=${ids.sw}`))
  // 영역 머리 "상세 보기 →" 는 상세로
  await page.goto(`${url}&assign=${ids.sw}`)
  await page.getByRole('complementary', { name: '할당 영역' }).getByRole('link', { name: '상세 보기 →' }).click()
  await expect(page).toHaveURL(new RegExp(`/ko/software/${ids.sw}$`))

  await page.setViewportSize({ width: 390, height: 1000 })
  await page.goto(url)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  expect(await overflowsX(page)).toBe(false)
  await shot(page, 'r189-software-light-390')
  expect(errors).toEqual([])
})

test('쓰기 권한 없는 사용자 — 행을 누르면 소프트웨어 상세 (R-189)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(5)
  const ids = await seed(page, tag)
  const { ctx, user } = await plainUser(browser, page, tag)
  try {
    await user.goto(`/ko/software?q=${encodeURIComponent(tag)}`)
    const row = user.locator('.software__table tbody tr').filter({ hasText: `예시 디자인 도구 ${tag}` })
    await expect(user.locator('.software__open')).toHaveCount(0)
    await row.locator('.software__plan').click()
    await expect(user).toHaveURL(new RegExp(`/ko/software/${ids.sw}$`))
  } finally {
    await ctx.close()
  }
})

test('같은 꼴 — 상세 · 플랜 요약 · 대시보드 · 임직원 · 자산 상세의 게이지 (R-189)', async ({ page }) => {
  test.setTimeout(150_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const ids = await seed(page, tag)
  await page.setViewportSize({ width: 1280, height: 1000 })

  // 소프트웨어 상세 — "이용자 / 시트" 카드 · 플랜 요약은 게이지(칸 없음)
  await page.goto(`/ko/software/${ids.chat}`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await expect(page.locator('.sw-grid')).toHaveCount(0)
  const kpi = page.locator('.software-detail__summary > div').filter({ has: page.locator('dt', { hasText: '이용자 / 시트' }) })
  await expect(kpi.getByRole('img')).toHaveAttribute('aria-label', '시트 2개 가운데 2개 사용, 1시트 초과')
  expect(await width(kpi.locator('.seat__bar > span'))).toBe(100)
  await shot(page, 'r189-software-detail-card', page.locator('.software-detail__summary'))

  // 대시보드 "시트 사용" — 8px 게이지 하나, "칸 하나" 줄 없음
  await page.goto('/ko')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const seats = page.locator('.info-card--seats')
  if (await seats.count()) {
    await expect(seats.locator('.info-grid')).toHaveCount(0)
    await expect(seats).not.toContainText('칸 하나')
    if (await seats.locator('.seat__bar').count()) await expect(seats.locator('.seat__bar')).toHaveCSS('height', '8px')
    await shot(page, 'r189-dashboard-seats', seats)
  }

  // 미사용 시트 비용 플랜 카드 — 게이지
  await page.goto('/ko/finance/idle-seats')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  await expect(page.locator('.sw-grid')).toHaveCount(0)
  const idleCard = page.locator('.idle-plan').first()
  if (await idleCard.count()) await shot(page, 'r189-idle-plan-card', idleCard)

  // 임직원 — 재직 상태는 쌓인 게이지(점 없음), 보유 자산은 숫자만
  await page.goto('/ko/people')
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const status = page.getByRole('region', { name: '재직 상태' })
  await expect(status.locator('.people-fig__dot')).toHaveCount(0)
  await expect(status.locator('.people-fig__ratio')).toHaveCSS('height', '8px')
  await expect(page.locator('.people__held-marks')).toHaveCount(0)
  await shot(page, 'r189-people-status', status)
  // 보유 자산 열은 공용 DB 에서 목록이 길어 화면 한 장으로
  if (process.env.SHOT_DIR) await page.screenshot({ path: `${process.env.SHOT_DIR}/r189-people-held.png` })

  // 자산 상세 — 보안 등급 게이지
  const asset = await post(page, '/api/lifecycle/assets', {
    name: `예시 노트북 ${tag}`, classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await page.goto(`/ko/assets/${asset.id}`)
  await page.evaluate(() => { document.documentElement.dataset.theme = 'light' })
  const grade = page.getByRole('region', { name: '보안 등급' })
  await expect(grade.locator('.asset-kpi__grade')).toHaveCSS('height', '8px')
  await expect(grade.locator('.asset-kpi__grade > span')).toHaveCount(1)
  await shot(page, 'r189-asset-grade', grade)
  expect(errors).toEqual([])
})
