import { randomBytes } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { ADMIN, ensureAdminPerson, pickChip, watchErrors } from './helpers'

/**
 * 리뷰 R-76(QA 순회 2026-12-03 셋째 #4 ~ #7, 03-decisions 13-171 ②) — 공용계정 화면의 어긋남. 마(#8)는 시드 최고 관리자가
 * 임직원과 이어지기 전에 봐야 해서 따로 둔다(`e2e/account-unlinked.spec.ts`).
 *
 * - 가 — 이관 요청 상자의 체크 칸이 글 입력칸 모양(높이 32 · 너비 200)에 걸리지 않는다: 1280px 에서 체크 칸 너비 20px 이하, 이름은 한 줄.
 * - 나 — 받는 사람 상자의 문장이 지정한 사람을 따른다: 공용 계정을 만들며 고른 것 · 최고 관리자의 지정.
 * - 다 — 이관 대기 중인 받는 사람에게 접근자 명단은 숨김이다: "접근 가능자" 줄도 "아직 기록된 명단이 없습니다." 도 없다.
 * - 라 — 공용계정 등록 폼의 접근 가능자 체크 목록이 같은 이름 둘을 "조직 · 직책" 으로 가른다 — 화면 낭독기가 읽는 이름표로도.
 *
 * 받는 사람 계정은 이 테스트가 만든다 — 관리자가 임직원 한 명에게 계정 생성으로 계정을 만들고(임시 비밀번호는 api 응답에서 받아
 * 메모리에만 둔다 · 찍지 않는다), 새 비밀번호도 테스트 안에서 만들어 쓰고 버린다. 출처 IP 는 문서용 예약 대역(RFC 5737)
 * 203.0.113.10 ~ 49 — 다른 테스트의 대역과 겹치지 않는다. 메일 · 조직 · 사람 이름은 지어낸 것이다(03-decisions 13-150).
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  return (await res.json()) as T
}

/** 권한 그룹 없는 사용자 하나로 들어간 브라우저 — 비밀번호 변경까지 마친다 */
async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r76-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 받는 사람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()

  const ip = `203.0.113.${10 + (Number.parseInt(tag, 16) % 40)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 테스트와 한 버킷을 나눠 429 를 받는다(R-81)
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko/accounts/shared')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  // 비밀번호 변경 화면에도 메뉴가 보인다 — 주소로 넘어갔는지 본다(07-pitfalls 47)
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user, personId: person.id }
}

test('공용계정 — 이관 요청 상자의 접근 가능자 칸 · 지정한 사람의 문장 · 숨긴 명단 · 등록 폼의 같은 이름 (R-76 가 ~ 라)', async ({ page, browser }) => {
  const tag = randomBytes(3).toString('hex')
  // 공용 계정은 만든 사람이 임시 책임자다 — 테스트 계정을 임직원과 이어 둔다(R-30)
  await ensureAdminPerson(page)
  const people = (await (await page.request.get('/api/directory/people')).json()) as { id: string; email?: string }[]
  const me = people.find((p) => p.email?.toLowerCase() === ADMIN.email.toLowerCase())!
  // 카드는 소프트웨어 이름으로 가른다 — 로그인 아이디는 맡기 전의 받는 사람에게 보이지 않는다(`shared.loginId` 는 지금 책임자 기준)
  const madeSw = `E2E 공용 R76 만듦 ${tag}`
  const asgSw = `E2E 공용 R76 지정 ${tag}`
  const { id: madeSwId } = await post(page, '/api/account/software', { name: madeSw, vendor: null, type: 'SAAS', note: null })
  const { id: asgSwId } = await post(page, '/api/account/software', { name: asgSw, vendor: null, type: 'SAAS', note: null })

  // 같은 이름 둘 — 조직이 다르다(라)
  const name = `E2E 동명 ${tag}`
  const dev = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 개발팀 ${tag}` })
  const ops = await post(page, '/api/directory/orgs', { parentId: null, name: `E2E 운영팀 ${tag}` })
  const twinA = await post(page, '/api/directory/people', { name, email: `r76-a-${tag}@example.com`, orgId: dev.id, jobRoleId: null, title: '선임' })
  const twinB = await post(page, '/api/directory/people', { name, email: `r76-b-${tag}@example.com`, orgId: ops.id, jobRoleId: null, title: null })

  const { ctx, user, personId: receiver } = await plainUser(browser, page, tag)
  try {
    // ── 받는 사람이 기다리는 공용 계정 둘 — 하나는 만들며 고름(나), 하나는 최고 관리자가 지정 ──
    await post(page, '/api/account/accounts', {
      softwareId: madeSwId, planId: null, personId: null, isAdmin: true, consumesSeat: false, isShared: true,
      sharedAccountResponsibleId: receiver, loginId: `r76-made-${tag}`, access: [twinA.id],
    })
    // 둘째는 테스트 계정이 맡은 채로 만든 뒤 최고 관리자로서 받는 사람을 지정한다
    const assigned = await post(page, '/api/account/accounts', {
      softwareId: asgSwId, planId: null, personId: null, isAdmin: true, consumesSeat: false, isShared: true,
      sharedAccountResponsibleId: me.id, loginId: `r76-asg-${tag}`, access: [twinB.id],
    })
    const asked = await page.request.post(`/api/account/accounts/${assigned.id}/responsible`, {
      data: { personId: receiver, reason: `E2E R-76 지정 ${tag}` },
    })
    expect(asked.status(), 'assign').toBeLessThan(300)

    const errors = watchErrors(user)
    await user.goto('/ko/accounts/shared')
    const made = user.locator('.shared-card').filter({ hasText: madeSw })
    const byAdmin = user.locator('.shared-card').filter({ hasText: asgSw })
    await expect(made).toHaveCount(1)
    await expect(byAdmin).toHaveCount(1)
    // 맡기 전에는 로그인 아이디도 보이지 않는다(공개 범위 그대로)
    await expect(made).not.toContainText(`r76-made-${tag}`)

    // ── 나 — 문장이 지정한 사람을 따른다 ──
    await expect(made.locator('.mgr-transfer > p').first())
      .toHaveText('공용 계정을 등록한 사람이 회원님을 이 공용 계정의 관리 책임자로 지정했습니다. 지금 이 계정을 쓰는 사람(접근 가능자)을 선택하고 확인하면 맡습니다.')
    await expect(byAdmin.locator('.mgr-transfer > p').first())
      .toHaveText('최고 관리자가 회원님을 이 공용 계정의 관리 책임자로 지정했습니다. 지금 이 계정을 쓰는 사람(접근 가능자)을 선택하고 확인하면 맡습니다.')

    // ── 다 — 맡기 전에는 명단이 숨김이다: 줄도, "기록 없음" 도 없다 ──
    for (const card of [made, byAdmin]) {
      await expect(card.locator('.shared-card__facts')).toHaveCount(0)
      await expect(card).not.toContainText('아직 기록된 명단이 없습니다.')
    }

    // ── 가 — 이관 요청 상자의 접근 가능자는 폼 안 여러 사람 칸(13-365) — 찾아 고르면 칩으로 남고 × 로 뺀다 ──
    const box = made.locator('.mgr-transfer .pick--many')
    await expect(box.locator('input.pick__search')).toBeVisible()
    // 닫힌 상태 — 후보 목록이 없다
    await expect(box.getByRole('listbox')).toHaveCount(0)
    await pickChip(box, `E2E 받는 사람 ${tag}`, receiver)
    await expect(box.locator('.pick__chip')).toHaveText([`E2E 받는 사람 ${tag}×`])
    await box.locator('.pick__chip button').click()
    await expect(box.locator('.pick__chip')).toHaveCount(0)
    // 거절 사유 칸은 글 입력칸 모양 그대로
    const note = made.locator('.mgr-transfer > input')
    await expect(note).toHaveCSS('height', '32px')
    expect(errors).toEqual([])
  } finally {
    await ctx.close()
  }

  // ── 라 — 등록 폼의 접근 가능자 칸: 같은 이름 둘이 후보 줄의 조직으로 갈리고, 고른 사람만 칩으로 남는다(13-362 ⑤) ──
  await page.setViewportSize({ width: 1280, height: 900 })
  await page.goto('/ko/accounts/shared')
  await page.getByRole('link', { name: '공용 계정 등록' }).click()
  const pick = page.locator('.shared-new .pick--many')
  await pick.locator('input.pick__search').fill(name)
  await expect(pick.locator(`[role="option"][data-id="${twinA.id}"] .pick__sub`)).toHaveText(`E2E 개발팀 ${tag}`)
  await expect(pick.locator(`[role="option"][data-id="${twinB.id}"] .pick__sub`)).toHaveText(`E2E 운영팀 ${tag}`)
  await pick.locator(`[role="option"][data-id="${twinA.id}"]`).click()
  await expect(pick.locator('.pick__chip')).toHaveCount(1)
  // 선택해도 목록은 열린 채 — 고른 사람은 빠지지 않고 체크 표시(13-365 ①②)
  await expect(pick.locator(`[role="option"][data-id="${twinA.id}"]`)).toHaveAttribute('aria-selected', 'true')
  await expect(pick.locator(`[role="option"][data-id="${twinA.id}"] .pick__check`)).toHaveText('✓')
  await expect(pick.locator(`[role="option"][data-id="${twinB.id}"]`)).toHaveAttribute('aria-selected', 'false')
})
