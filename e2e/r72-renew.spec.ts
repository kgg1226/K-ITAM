import { randomBytes } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-72 — 계약 갱신 · 연도별 비용(03-decisions 13-166, screens 계약 "갱신 · 연도별 비용").
 *
 * - 대시보드 곧 만료의 계약 줄 "갱신" → 앞 계약 값이 채워진 등록 화면(시작일 = 앞 종료일 다음 날, 금액 아래 "지난 계약 ₩…")
 *   → 금액만 고쳐 저장 → 새 계약 상세의 "연도별 비용" 이 두 줄(앞 계약 · 이 계약, 전년 대비 +8.3%).
 * - 일회성 계약은 갱신이 없다 — 곧 만료에 오지 않고, 계약 목록 줄 · 상세에 "갱신" 이 없다.
 * - 비용 **조회만** 하는 계정 — 곧 만료에 계약 줄은 보이지만 "갱신" 은 없다.
 * - 갱신한 앞 계약은 갱신 창에서 빠진다(03-decisions 13-169 ②, 리뷰 R-73) — 곧 만료에는 뒤 계약 줄만, 앞 계약의 목록 줄 · 상세에 "갱신" 이 없다.
 *   앞 계약 상세에는 "갱신 n일 지남" 도 없다(13-170, 리뷰 R-74) — 뒤 계약 상세에는 있다.
 *
 * 곧 만료는 가까운 순 다섯 줄이라 지난 것이 위다. 다른 시험이 남긴 지난 항목(1990 년 무상 수리)보다 앞서도록 1975 년에 끝난 계약을
 * 쓴다. 이 시험이 만든 계약은 끝에 지운다(결제가 없어 지워진다) — 다음 실행의 다섯 줄을 차지하지 않게.
 *
 * 조회만 하는 계정은 이 시험이 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 두고 찍지 않는다(r65-server.spec 과 같은 길).
 * 출처 IP 는 문서용 예약 대역(RFC 5737) 203.0.113.100 ~ 149 — 다른 시험의 대역과 겹치지 않는다. 메일은 example.com,
 * 이름은 지어낸 것이다(03-decisions 13-150).
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  return (await res.json()) as T
}

const contract = (name: string, cycle: 'ANNUAL' | 'ONETIME', softwareId: string) => ({
  name, vendor: '예시 벤더', cycle, amount: '1200000', currency: 'KRW',
  startDate: '1974-07-01', endDate: '1975-06-30', months: 12, renewDate: null, autoRenew: false, softwareIds: [softwareId],
})

/** 비용 조회(1)만 있는 권한 그룹의 사용자 하나로 들어간 브라우저 — 비밀번호 변경까지 마친다 */
async function costViewer(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r72-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 비용 조회 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  const group = await post(page, '/api/admin/groups', {
    id: null, name: `E2E 비용 조회 ${tag}`, description: null, levels: { cost: 1 }, memberIds: [granted.userId], reason: 'e2e R-72',
  })

  const ip = `203.0.113.${100 + (Number(tag) % 50)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 시험과 한 버킷을 나눠 429 를 받는다(R-81)
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko/contracts')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  const [changed] = await Promise.all([
    user.waitForResponse((r) => r.url().includes('/api/auth/change-password'), { timeout: 20_000 }),
    user.click('button[type=submit]'),
  ])
  // 응답 본문은 싣지 않는다 — 상태 코드만(R-81)
  expect(changed.status(), '비밀번호 변경 응답').toBe(200)
  // 비밀번호 변경 화면에도 메뉴가 보인다 — 주소로 넘어갔는지 본다(07-pitfalls 47)
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user, groupId: group.id }
}

test('갱신 — 곧 만료 "갱신" → 채워진 등록 화면 → 금액 고쳐 저장 → 연도별 비용 두 줄, 일회성 · 조회만 하는 계정엔 단추 없음(R-72)', async ({ page, browser }) => {
  const errors = watchErrors(page)
  const tag = String(Date.now()).slice(-6)
  const name = `E2E 갱신 ${tag}`
  const onetime = `E2E 갱신 일회성 ${tag}`
  const sw = await post(page, '/api/account/software', { name: `E2E 갱신 도구 ${tag}`, vendor: null, type: 'SAAS', note: null })
  const made: string[] = []
  try {
    const prev = await post(page, '/api/cost/contracts', contract(name, 'ANNUAL', sw.id))
    made.push(prev.id)
    const once = await post(page, '/api/cost/contracts', contract(onetime, 'ONETIME', sw.id))
    made.push(once.id)

    // ── 대시보드 곧 만료 — 계약 줄에 "갱신", 일회성은 오지 않는다 ──
    await page.goto('/ko')
    const soon = page.getByRole('region', { name: '곧 만료' })
    await expect(soon.locator('tbody tr').filter({ hasText: onetime })).toHaveCount(0)
    const row = soon.locator('tbody tr').filter({ hasText: name })
    await expect(row).toHaveCount(1)
    // 줄마다 같은 글자 "갱신" — 이름에 계약 이름이 이어진다
    const renew = row.getByRole('link', { name: `갱신 ${name}` })
    await expect(renew).toHaveAttribute('href', `/ko/contracts/new?renewFrom=${prev.id}`)
    await renew.click()
    await page.waitForURL(new RegExp(`/ko/contracts/new\\?renewFrom=${prev.id}$`))

    // ── 채워진 등록 화면 ──
    await expect(page.locator('.contract__prev')).toContainText(name)
    await expect(page.locator('.contract__prev')).toContainText('1974/07/01 ~ 1975/06/30')
    await expect(page.locator('#name')).toHaveValue(name)
    await expect(page.getByLabel('시작일', { exact: true })).toHaveValue('1975/07/01')
    await expect(page.getByLabel('종료일', { exact: true })).toHaveValue('1976/06/30')
    const amount = page.locator('#amount')
    await expect(amount).toHaveAccessibleDescription(/지난 계약 ₩1,200,000/)
    await amount.fill('1300000')
    const [saved] = await Promise.all([
      page.waitForResponse((r) => r.url().endsWith('/api/cost/contracts') && r.request().method() === 'POST'),
      page.locator('button[type=submit]').click(),
    ])
    expect(saved.status()).toBe(201)
    const { id: nextId } = (await saved.json()) as { id: string }
    made.unshift(nextId)
    await page.waitForURL(new RegExp(`/ko/contracts/${nextId}$`))

    // ── 새 계약 상세 — 연도별 비용 두 줄 ──
    const years = page.getByRole('region', { name: '연도별 비용' })
    const lines = years.locator('tbody tr')
    await expect(lines).toHaveCount(2)
    await expect(lines.nth(0).locator('th')).toHaveText('1974')
    await expect(lines.nth(0).getByRole('link', { name: '1974' })).toHaveAttribute('href', `/ko/contracts/${prev.id}`)
    // 금액에 주기 꼬리(13-174 ⑤, 리뷰 R-86 나) — 연간은 "/년"
    await expect(lines.nth(0).locator('td').nth(1)).toHaveText('₩1,200,000/년')
    await expect(lines.nth(0).locator('td').nth(2)).toHaveText('—')
    await expect(lines.nth(1)).toHaveAttribute('aria-current', 'true')
    await expect(lines.nth(1).locator('th')).toHaveText('1975 이 계약')
    await expect(lines.nth(1).locator('td').nth(0)).toHaveText('1975/07/01 ~ 1976/06/30')
    await expect(lines.nth(1).locator('td').nth(1)).toHaveText('₩1,300,000/년')
    await expect(lines.nth(1).locator('td').nth(2)).toHaveText('+8.3%')
    // 앞 계약 상세에서도 같은 두 줄 — 사슬은 어느 계약에서 보아도 같다
    await page.goto(`/ko/contracts/${prev.id}`)
    await expect(page.getByRole('region', { name: '연도별 비용' }).locator('tbody tr')).toHaveCount(2)
    // 갱신한 앞 계약에는 "갱신" 이 없다 — 뒤 계약이 생기면 갱신을 처리한 것이다(13-169 ②, 리뷰 R-73)
    await expect(page.getByRole('link', { name: '갱신', exact: true })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '수정', exact: true })).toBeVisible()
    // 남은 날도 없다 — 갱신을 처리한 계약이다(13-170, 리뷰 R-74). 갱신일 날짜는 그대로
    await expect(page.locator('main .dday')).toHaveCount(0)
    await expect(page.locator('main')).not.toContainText(/갱신 \d+일 (전|지남)|오늘 갱신/)
    await expect(page.locator('main')).toContainText('1975/06/30')

    // ── 갱신 뒤 대시보드 곧 만료 — 앞 계약 줄은 빠지고 뒤 계약 줄(같은 이름)이 "갱신" 을 든다(R-73) ──
    await page.goto('/ko')
    const soonAfter = page.getByRole('region', { name: '곧 만료' })
    await expect(soonAfter.locator(`a[href="/ko/contracts/${nextId}"]`)).toHaveCount(1)
    await expect(soonAfter.locator(`a[href="/ko/contracts/${prev.id}"]`)).toHaveCount(0)
    await expect(soonAfter.getByRole('link', { name: `갱신 ${name}` })).toHaveAttribute('href', `/ko/contracts/new?renewFrom=${nextId}`)
    // 갱신 등록 주소도 404 — 화면으로 열면 콘솔에 404 가 남아 오류 감시에 걸리므로 요청으로 본다
    expect((await page.request.get(`/ko/contracts/new?renewFrom=${prev.id}`)).status()).toBe(404)

    // ── 일회성 — 목록 줄 · 상세에 "갱신" 없음 ──
    await page.goto(`/ko/contracts?q=${encodeURIComponent(onetime)}`)
    const onceRow = page.locator('.contracts__table tbody tr').filter({ hasText: onetime })
    await expect(onceRow).toHaveCount(1)
    await expect(onceRow.getByRole('link', { name: /^갱신/ })).toHaveCount(0)
    await page.goto(`/ko/contracts/${once.id}`)
    await expect(page.getByRole('link', { name: '갱신', exact: true })).toHaveCount(0)
    await expect(page.getByRole('link', { name: '수정', exact: true })).toBeVisible()
    // 반대로 연간 계약은 목록 줄 · 상세에 "갱신" 이 있다 — 갱신한 앞 계약(1974 년) 줄에는 없고 뒤 계약(1975 년) 줄에만(R-73)
    await page.goto(`/ko/contracts?q=${encodeURIComponent(name)}`)
    const annual = page.locator('.contracts__table tbody tr').filter({ hasText: name }).filter({ hasNotText: '일회성' })
    const nextRow = annual.filter({ hasText: '1975/07/01' })
    const prevRow = annual.filter({ hasText: '1974/07/01' })
    await expect(nextRow).toHaveCount(1)
    await expect(prevRow).toHaveCount(1)
    await expect(nextRow.getByRole('link', { name: new RegExp(`^갱신 ${name}`) })).toHaveCount(1)
    await expect(prevRow.getByRole('link', { name: /^갱신/ })).toHaveCount(0)
    await page.goto(`/ko/contracts/${nextId}`)
    await expect(page.getByRole('link', { name: '갱신', exact: true })).toHaveAttribute('href', `/ko/contracts/new?renewFrom=${nextId}`)
    // 뒤 계약(아직 갱신하지 않음)은 남은 날을 그린다 — 1976 년에 끝나 "지남"
    await expect(page.locator('main .dday').first()).toHaveText(/^갱신 \d+일 지남$/)

    // ── 비용 조회만 하는 계정 — 곧 만료에 계약 줄은 있고 "갱신" 은 없다, 등록 화면 주소로 열면 404 ──
    const { ctx, user, groupId } = await costViewer(browser, page, tag)
    try {
      await user.goto('/ko')
      const viewRow = user.getByRole('region', { name: '곧 만료' }).locator('tbody tr').filter({ hasText: name })
      await expect(viewRow.first()).toBeVisible()
      await expect(user.getByRole('region', { name: '곧 만료' }).getByRole('link', { name: /^갱신/ })).toHaveCount(0)
      await user.goto(`/ko/contracts/${nextId}`)
      await expect(user.getByRole('region', { name: '연도별 비용' }).locator('tbody tr')).toHaveCount(2)
      await expect(user.getByRole('link', { name: '갱신', exact: true })).toHaveCount(0)
      expect((await user.goto(`/ko/contracts/new?renewFrom=${prev.id}`))?.status()).toBe(404)
    } finally {
      await ctx.close()
      // 소속 인원이 있는 그룹은 지워지지 않는다 — 인원을 빼고 지운다
      const emptied = await page.request.post('/api/admin/groups', {
        data: { id: groupId, name: `E2E 비용 조회 ${tag}`, description: null, levels: { cost: 1 }, memberIds: [], reason: 'e2e R-72 정리' },
      })
      const removed = await page.request.delete('/api/admin/groups', { data: { id: groupId, reason: 'e2e R-72 정리' } })
      expect([emptied.status(), removed.status()]).toEqual([200, 204])
    }
    expect(errors).toEqual([])
  } finally {
    // 뒤 계약부터 — 앞 계약을 지워도 뒤 계약의 previousId 는 비워지지만(SET NULL) 순서대로 지운다
    for (const id of made) await page.request.delete(`/api/cost/contracts/${id}`)
  }
})
