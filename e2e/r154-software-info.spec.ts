import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { kstDay, overflowsX, setPlanSeats, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-154 — 소프트웨어 현황 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/SoftwareInfo.png`).
 * - 최고 관리자 — 이 테스트가 만든 소프트웨어 셋(상한 5시트에 3명 · 상한 2시트에 3명(1시트 초과) · 상한 없는 플랜에 1명,
 *   연 ₩1,200,000 계약 40일 뒤 갱신 · 연 ₩2,400,000 계약 70일 뒤 갱신)을 검색어로 걸러 위 세 카드(월간 비용 · 시트 사용 ·
 *   90일 안 갱신 — 13-236)와 목록을 본다. 시트를 넘긴 줄은 끝까지 채운 게이지(--u4) · 붉은 "n시트 초과"(13-251, 리뷰 R-189).
 *   카드 보기 · 전환은 없앴고 예전 주소의 view=table 은 무시한다.
 *   0건인 필터 칩은 숨기지 않고 비활성이다. 밝은 · 어두운 × 1280 · 390px 에서 가로 넘침 없음.
 * - 값이 적을 때 — 계약이 없는 소프트웨어 하나로 거르면 월간 비용 ₩0 과 안내 줄, 갱신 0건 안내 줄.
 * - 권한 그룹 없는 사용자 — 금액이 공개 범위 밖이면 금액 카드 · 갱신 카드 · 표의 금액 열이 통째로 빠지고 이름은 상세 링크다.
 * 사용자는 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 둔다. 출처 IP 는 문서용 예약 대역 192.0.2.150 ~ 199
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

async function seed(page: Page, tag: string) {
  const sw = await post<{ id: string }>(page, '/api/account/software', { name: `예시 디자인 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const plan = await post<{ id: string }>(page, '/api/account/plans', { softwareId: sw.id, name: '팀', seatTotal: 5, unitPrice: null, currency: null, order: 1 })
  const wiki = await post<{ id: string }>(page, '/api/account/software', { name: `예시 사내 위키 ${tag}`, vendor: null, type: 'INTERNAL', note: null })
  const open = await post<{ id: string }>(page, '/api/account/plans', { softwareId: wiki.id, name: '전사', seatTotal: null, unitPrice: null, currency: null, order: 1 })
  const chat = await post<{ id: string }>(page, '/api/account/software', { name: `예시 협업 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const small = await post<{ id: string }>(page, '/api/account/plans', { softwareId: chat.id, name: '소규모', seatTotal: null, unitPrice: null, currency: null, order: 1 })
  for (let n = 1; n <= 3; n++) {
    const p = await post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r154-${tag}-${n}@example.com`, name: `예시 사용자 ${tag}-${n}`, orgId: null, jobRoleId: null })
    await post(page, '/api/account/accounts', { softwareId: sw.id, planId: plan.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r154-${tag}-${n}` })
    await post(page, '/api/account/accounts', { softwareId: chat.id, planId: small.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r154c-${tag}-${n}` })
    if (n === 1) await post(page, '/api/account/accounts', { softwareId: wiki.id, planId: open.id, personId: p.id, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: `r154w-${tag}` })
  }
  // 넘는 할당은 막히므로(03-decisions 13-223) 상한 없이 할당을 마친 뒤 상한을 2로 줄인다(03-flows 10 — 상한을 줄인 경우)
  await setPlanSeats(page, chat.id, small.id, 2)
  const y = Number(kstDay().slice(0, 4))
  await post(page, '/api/cost/contracts', {
    name: `예시 디자인 도구 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: `${y - 1}-01-01`, endDate: kstDay({ days: 40 }), renewDate: kstDay({ days: 40 }), autoRenew: false, softwareIds: [sw.id],
  })
  await post(page, '/api/cost/contracts', {
    name: `예시 협업 도구 계약 ${tag}`, vendor: null, cycle: 'ANNUAL', amount: '2400000', currency: 'KRW',
    startDate: `${y - 1}-01-01`, endDate: kstDay({ days: 70 }), renewDate: kstDay({ days: 70 }), autoRenew: false, softwareIds: [chat.id],
  })
  return { sw: sw.id, wiki: wiki.id, chat: chat.id, small: small.id }
}

async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r154-user-${tag}@example.com`
  const { id } = await post<{ id: string }>(page, '/api/directory/people', { email, name: `E2E 목록 열람 ${tag}`, orgId: null, jobRoleId: null })
  const { tempPassword } = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: id })
  expect(tempPassword).toBeTruthy()
  const ip = `192.0.2.${150 + randomInt(50)}`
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

const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true })

test('소프트웨어 현황 — 세 카드 · 목록(게이지), 밝은 · 어두운 × 1280 · 390px (R-154)', async ({ page }) => {
  test.setTimeout(180_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const ids = await seed(page, tag)
  const url = `/ko/software?q=${encodeURIComponent(tag)}`

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(url)
  const month = region(page, '월간 비용 (이번 달)')
  // 월 환산은 계약 기간의 달 수로 나눈 값(03-flows 12) — 금액은 범례 두 줄과 막대 글자가 같은지로 본다
  await expect(month.locator('.info-card__big')).toHaveText(/^₩[1-9][\d,]*$/)
  const bar = month.getByRole('img')
  await expect(bar).toHaveAttribute('aria-label', new RegExp(`^이번 달 월간 비용 구성 — .*예시 협업 도구 ${tag} ₩[\\d,]+.*예시 디자인 도구 ${tag} ₩[\\d,]+`))
  await expect(month.locator('.sw-legend li')).toHaveCount(2)
  const label = (await bar.getAttribute('aria-label'))!
  const krw = label.match(new RegExp(`예시 디자인 도구 ${tag} (₩[\\d,]*\\d)`))![1]
  const chatKrw = label.match(new RegExp(`예시 협업 도구 ${tag} (₩[\\d,]*\\d)`))![1]
  const seats = region(page, '시트 사용')
  await expect(seats.locator('.info-card__big')).toHaveText('6 / 7')
  await expect(seats.getByRole('img')).toHaveAttribute('aria-label', '시트 7개 가운데 6개 사용, 1시트 초과')
  await expect(seats).toContainText('미사용 2')
  await expect(seats.locator('.is-bad')).toHaveText('초과 1곳 1시트')
  // "상한 있는 플랜 n개 기준" 은 뺐다(13-247, R-184)
  await expect(seats).not.toContainText('상한 있는 플랜')
  const renew = region(page, '90일 안 갱신')
  await expect(renew.locator('.info-card__big')).toHaveText('2 건')
  // 지난 갱신이 없으면 보조 줄은 "90일 안 n건" 만(13-236)
  await expect(renew.locator('.sw-renew__split')).toHaveText('90일 안 2건')
  await expect(renew).toContainText(`가장 이른 것 · 예시 디자인 도구 ${tag}`)

  // 소프트웨어 목록(카드 보기는 없앴다 — 13-251, R-189). 상한 있는 줄은 게이지, 넘긴 줄은 끝까지 채운 --u4 와 붉은 "n시트 초과",
  // 상한 없는 줄은 막대 없이 "n / 무제한". 카드 · 목록 전환은 없다
  await expect(page.getByRole('navigation', { name: '보기' })).toHaveCount(0)
  const rows = page.locator('.software__table tbody tr')
  await expect(rows).toHaveCount(3)
  const design = rows.filter({ hasText: `예시 디자인 도구 ${tag}` })
  await expect(design.locator('.seat__count a')).toHaveText('3 / 5')
  await expect(design.locator('.seat__bar > span')).toHaveAttribute('style', /width: ?60%/)
  await expect(design).toContainText(krw)
  const chat = rows.filter({ hasText: `예시 협업 도구 ${tag}` })
  await expect(chat.locator('.seat__count a')).toHaveText('3 / 2')
  await expect(chat.locator('.seat__bar > span')).toHaveClass('u4')
  await expect(chat.locator('.seat__bar > span')).toHaveAttribute('style', /width: ?100%/)
  await expect(chat.locator('.seat__over')).toHaveText('1시트 초과')
  await expect(chat).toContainText(chatKrw)
  const wiki = rows.filter({ hasText: `예시 사내 위키 ${tag}` })
  await expect(wiki).toContainText('1 / 무제한')
  await expect(wiki.locator('.seat__bar')).toHaveCount(0)
  // 시트 초과 칩은 1건이라 누를 수 있다
  await expect(page.locator('.status-btn--off').filter({ hasText: '시트 초과' })).toHaveCount(0)
  await expect(page.getByRole('link', { name: /시트 초과/ })).toBeVisible()
  await shot(page, 'r154-software-light-1280')
  // 예전 주소의 view=table 은 받아도 무시한다 — 같은 목록
  await page.goto(`${url}&view=table`)
  await expect(rows).toHaveCount(3)
  // 필터 칩(카드 제목도 "90일 안 갱신" 이라 건수가 붙은 칩 이름으로 고른다)
  await page.locator('a.status-btn', { hasText: '90일 안 갱신' }).click()
  await expect(page).toHaveURL(/state=renew/)
  await expect(page).not.toHaveURL(/view=table/)
  await expect(rows).toHaveCount(2)
  void ids

  for (const theme of ['light', 'dark'] as const) {
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 1000 })
      await page.goto(url)
      if (theme === 'dark') {
        await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
        await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
      }
      expect(await overflowsX(page), `${theme} ${width}px 가로 넘침`).toBe(false)
      if (!(theme === 'light' && width === 1280)) await shot(page, `r154-software-${theme}-${width}`)
    }
  }
  expect(errors).toEqual([])
})

test('값이 적을 때 — 월간 비용 ₩0 과 안내 줄, 90일 안 갱신 0건 안내 줄(R-154)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = uniqueTag(6)
  await post(page, '/api/account/software', { name: `예시 빈 도구 ${tag}`, vendor: null, type: 'PACKAGE', note: null })
  for (const [theme, width] of [['light', 1280], ['light', 390], ['dark', 1280], ['dark', 390]] as const) {
    await page.setViewportSize({ width, height: 1000 })
    await page.goto(`/ko/software?q=${encodeURIComponent(tag)}`)
    if (theme === 'dark') {
      await page.evaluate(() => { document.documentElement.dataset.theme = 'dark' })
      await expect.poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe('rgb(23, 24, 28)')
    }
    const month = region(page, '월간 비용 (이번 달)')
    await expect(month.locator('.info-card__big')).toHaveText('₩0')
    await expect(month.locator('.info-card__empty')).toHaveText('이번 달 비용이 없습니다')
    // 0건이어도 큰 숫자 "0 건" 과 안내 줄, 보조 줄은 없음(리뷰 214)
    await expect(region(page, '90일 안 갱신').locator('.info-card__big')).toHaveText('0 건')
    await expect(region(page, '90일 안 갱신').locator('.sw-renew__split')).toHaveCount(0)
    await expect(region(page, '90일 안 갱신').locator('.info-card__empty')).toHaveText('90일 안에 갱신할 소프트웨어가 없습니다')
    expect(await overflowsX(page)).toBe(false)
    await shot(page, `r154-software-sparse-${theme}-${width}`)
  }
  expect(errors).toEqual([])
})

test('권한 그룹 없는 사용자 — 금액이 공개 범위 밖이면 금액 · 갱신 카드와 금액 열이 없고 이름은 상세 링크(R-154 · R-189)', async ({ page, browser }) => {
  test.setTimeout(120_000)
  const tag = uniqueTag(5)
  await seed(page, tag)
  // 관리자가 본 금액 카드 유무 — 공개 범위 설정에 따라 일반 사용자도 볼 수 있다(07-permissions)
  const { ctx, user } = await plainUser(browser, page, tag)
  try {
    await user.goto(`/ko/software?q=${encodeURIComponent(tag)}`)
    await expect(user.locator('.software__table tbody tr')).toHaveCount(3)
    // 쓰기 권한이 없으면 이름은 상세 링크(할당 영역을 여는 버튼이 아니다)
    await expect(user.locator('.software__open')).toHaveCount(0)
    const money = await region(user, '월간 비용 (이번 달)').count()
    // 금액 카드가 없으면 갱신 카드 · 표의 금액 열도 없다 — 같은 공개 범위 하나로 판정한다
    expect(await region(user, '90일 안 갱신').count()).toBe(money)
    expect(await user.locator('.software__table thead th', { hasText: '월간 비용' }).count()).toBe(money)
    await shot(user, 'r154-software-plain-user')
  } finally {
    await ctx.close()
  }
})
