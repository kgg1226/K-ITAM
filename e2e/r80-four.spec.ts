import { randomBytes } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { gotoAuditRow, overflowsX, settleAudit, watchErrors } from './helpers'

/**
 * 리뷰 R-80(QA 순회 2026-12-03 넷째 #2 · #5 · #6 · #7, 03-decisions 13-171 ④) — 실사 표 · 자산 수정 · 비밀번호 변경 · CSV 미리보기.
 *
 * - 가 — 끊을 곳 없는 120자 자산 이름 · 60자 사람 이름이 있어도 1280px 실사 표의 감싸개가 넘치지 않는다(`scrollWidth` = `clientWidth`).
 *   자산번호 · 확인 칸은 정한 폭, 이름 · 사용자는 한 줄 말줄임과 `title`. 390px 은 감싸개가 가로로 스크롤한다.
 * - 나 — 자산 수정의 관리 책임자 "지금 …" 줄이 고르기 칸 위에 있다. `aria-describedby` 는 그대로.
 * - 다 — 프로필 메뉴로 스스로 들어온 비밀번호 변경에는 "최초 로그인입니다 …" 가 없고, `mustChangePassword` 로 끌려온 사람에게만 있다.
 * - 라 — CSV 미리보기 · 적용 결과가 칸을 CSV 열 이름(이름 · 시리얼)으로 적고, 날짜 오류는 "날짜 칸 {열 이름}: …", 이름 칸이 빈 행은
 *   자산번호를 한 번만 보인다.
 *
 * 열린 실사 회차가 있으면 닫고 이 테스트의 회차를 연다(operations.spec 과 같은 길 — 열린 회차는 하나뿐이다). 끝에 이 테스트의 회차를
 * 닫는데, 닫기 전에 `settleAudit` 로 항목을 모두 확인해 미확인을 남기지 않는다(리뷰 R-107 나). 예전에는 회차를 열어 둔 채 끝냈고,
 * 다음에 연 operations.spec 이 닫으면서 원장의 자산이 거의 전부 실사 미확인으로 남아 지난 회차 표가 실행마다 자산 수만큼 자랐다.
 *
 * 강제 변경 계정은 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 두고 찍지 않는다. 출처 IP 는 문서용 예약 대역
 * (RFC 5737) 203.0.113.50 ~ 99 — 다른 테스트의 대역과 겹치지 않는다. 메일 · 이름은 지어낸 것이다(03-decisions 13-150).
 */
const BASE = 'http://localhost:3000'
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const FORCED = '최초 로그인입니다. 비밀번호를 변경해야 다음으로 넘어갑니다.'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

async function assetNoOf(page: Page, id: string): Promise<string> {
  return ((await (await page.request.get(`/api/lifecycle/assets/${id}`)).json()) as { assetNo: string }).assetNo
}

test('실사 표 — 120자 자산 이름 · 60자 사람 이름이 있어도 1280px 에서 "확인" 열이 감싸개 안에 든다 (R-80 가)', async ({ page }) => {
  const errors = watchErrors(page)
  const tag = randomBytes(3).toString('hex')

  // ── 끊을 곳 없는 120자 자산 이름(자산 등록 최대 길이) · 60자 사람 이름 ──
  const assetName = `E2E${tag}${'나'.repeat(120 - 3 - tag.length)}`
  const holderName = `E2E${tag}${'가'.repeat(60 - 3 - tag.length)}`
  expect([assetName.length, holderName.length]).toEqual([120, 60])
  const holder = await post(page, '/api/directory/people', { email: `e2e-r80-holder-${tag}@example.com`, name: holderName, orgId: null, jobRoleId: null })
  const asset = await post(page, '/api/lifecycle/assets', { name: assetName, classId: null, ...blank })
  await post(page, `/api/lifecycle/assets/${asset.id}/action`, { action: 'ASSIGN', holderId: holder.id })
  const assetNo = await assetNoOf(page, asset.id)

  // ── 회차 열기 — 열린 회차가 있으면 먼저 닫는다 ──
  await page.setViewportSize({ width: 1280, height: 900 })
  // 열려 있던 회차(앞선 실행이 중간에 멈춘 것)를 닫아도 미확인이 쌓이지 않게 먼저 확인해 둔다(리뷰 R-107 나 — 이 테스트는 미확인 표시를 보지 않는다).
  // 확인한 뒤에는 마감 확인 창이 뜨지 않을 수 있어 `once` 대신 이 테스트 내내 받아들인다
  await settleAudit(page)
  page.on('dialog', (d) => d.accept())
  await page.goto('/ko/audit')
  if (await page.locator('.audit__controls').count()) {
    await page.click('.audit__controls button')
    await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })
  }
  const round = `E2E R-80 실사 ${tag}`
  await page.fill('.audit__open input', round)
  await page.click('.audit__open button[type=submit]')
  await gotoAuditRow(page, assetNo)

  const wrap = page.getByRole('region', { name: round })
  const row = wrap.locator('tbody tr').filter({ hasText: assetNo })
  await expect(row).toHaveCount(1, { timeout: 15_000 })
  await expect(wrap.locator('thead th')).toHaveText(['자산번호', '이름', '사용자', '확인'])

  // ── 1280px — 감싸개가 넘치지 않고 "확인" 단추가 감싸개 안 ──
  const fit = await wrap.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
  expect(fit.scroll).toBe(fit.client)
  const cells = row.locator('td')
  await expect(cells.nth(0)).toHaveText(assetNo)
  // 이름 · 사용자는 한 줄 말줄임 — 전체 글은 title, 칸 안에서 잘린다
  await expect(cells.nth(1)).toHaveAttribute('title', assetName)
  await expect(cells.nth(2)).toHaveAttribute('title', holderName)
  for (const i of [1, 2]) {
    const clipped = await cells.nth(i).evaluate((el) => el.scrollWidth > el.clientWidth)
    expect(clipped, `칸 ${i} 는 말줄임`).toBe(true)
  }
  const check = row.getByRole('button', { name: '확인' })
  await expect(check).toBeVisible()
  const [w, b] = [(await wrap.boundingBox())!, (await check.boundingBox())!]
  expect(b.x + b.width).toBeLessThanOrEqual(w.x + w.width)
  expect((await row.boundingBox())!.height).toBeLessThanOrEqual(48)

  // ── 390px — 화면은 옆으로 밀리지 않고 감싸개가 가로로 스크롤한다(키보드 초점을 받는다) ──
  await page.setViewportSize({ width: 390, height: 844 })
  expect(await overflowsX(page)).toBe(false)
  const narrow = await wrap.evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
  expect(narrow.scroll).toBeGreaterThan(narrow.client)
  await expect(wrap).toHaveAttribute('tabindex', '0')

  // ── 이 테스트의 회차를 닫는다 — 항목을 모두 확인한 뒤라 미확인이 남지 않는다(리뷰 R-107 나) ──
  await settleAudit(page)
  await page.goto('/ko/audit')
  await page.click('.audit__controls button') // 미확인이 없으면 확인 창이 뜨지 않는다
  await expect(page.locator('.audit__open')).toBeVisible({ timeout: 30_000 })

  expect(errors).toEqual([])
})

test('자산 수정 — 관리 책임자의 "지금 …" 줄은 고르기 칸 위, 도움말은 아래 (R-80 나)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  const tag = randomBytes(3).toString('hex')
  const asset = await post(page, '/api/lifecycle/assets', { name: `E2E 관리 책임자 줄 ${tag}`, classId: null, ...blank })

  await page.goto(`/ko/assets/${asset.id}/edit`)
  const now = page.locator('#manager-now')
  const select = page.locator('#manager')
  const help = page.locator('#manager-help')
  await expect(now).toHaveText('지금 없음')
  await expect(select).toHaveAttribute('aria-describedby', 'manager-now manager-help')
  const [n, s, h] = [(await now.boundingBox())!, (await select.boundingBox())!, (await help.boundingBox())!]
  expect(n.y + n.height).toBeLessThanOrEqual(s.y)
  expect(s.y + s.height).toBeLessThanOrEqual(h.y)
  // 문서 순서도 이름표 → 지금 줄 → 고르기 칸 → 도움말(화면 읽기 프로그램이 읽는 순서)
  const order = await page.locator('.asset-form__manager').evaluate((el) =>
    // 고르기 칸은 검색형 한 사람 칸(13-362) — 칸(#manager)을 감싼 조각이 그 자리다
    [...el.children].map((c) => c.id || (c.querySelector('#manager') ? 'manager' : c.tagName.toLowerCase())))
  expect(order.slice(0, 4)).toEqual(['label', 'manager-now', 'manager', 'manager-help'])

  expect(errors).toEqual([])
})

test('비밀번호 변경 — 스스로 들어오면 "최초 로그인입니다 …" 가 없고, 강제로 끌려온 사람에게만 있다 (R-80 다)', async ({ page, browser }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })

  // ── 스스로 들어옴 — 프로필 메뉴의 "비밀번호 변경" 과 같은 주소 ──
  await page.goto('/ko/password')
  const card = page.locator('.pw')
  await expect(card.getByRole('heading', { name: '비밀번호 변경' })).toBeVisible()
  await expect(card.locator('#cur')).toBeVisible()
  await expect(card).not.toContainText('최초 로그인')

  // ── 강제 — 계정 생성으로 임시 비밀번호 계정을 만들고 그 계정으로 아무 화면이나 열면 변경 화면으로 끌려온다 ──
  const tag = randomBytes(3).toString('hex')
  const email = `e2e-r80-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 첫 로그인 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  const ip = `203.0.113.${50 + (Number.parseInt(tag, 16) % 50)}`
  const ctx = await browser.newContext({
    baseURL: BASE, storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 900 },
    extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE },
  })
  try {
    const signIn = await ctx.request.post('/api/auth/sign-in/email', {
      headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
      data: { email, password: granted.tempPassword },
    })
    expect(signIn.status()).toBe(200)
    const them = await ctx.newPage()
    const theirErrors = watchErrors(them)
    await them.goto('/ko/software')
    await them.waitForURL(/\/password$/)
    await expect(them.locator('.pw')).toContainText(FORCED)
    expect(theirErrors).toEqual([])
  } finally {
    await ctx.close()
  }

  expect(errors).toEqual([])
})

test('CSV 미리보기 · 적용 결과 — 칸은 열 이름으로, 날짜 오류는 "날짜 칸 {열 이름}: …", 이름 없는 행은 자산번호 한 번 (R-80 라)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  const tag = randomBytes(3).toString('hex')
  const before = `E2E 미리보기 ${tag}`
  const after = `E2E 미리보기 바뀜 ${tag}`
  const a = await post(page, '/api/lifecycle/assets', { name: before, classId: null, ...blank })
  const b = await post(page, '/api/lifecycle/assets', { name: `E2E 미리보기 충돌 ${tag}`, classId: null, ...blank, serial: `SN-R80-${tag}-1` })
  const c = await post(page, '/api/lifecycle/assets', { name: `E2E 미리보기 날짜 ${tag}`, classId: null, ...blank })
  const [A, B, C] = [await assetNoOf(page, a.id), await assetNoOf(page, b.id), await assetNoOf(page, c.id)]

  await page.goto('/ko/import')
  await page.setInputFiles('.import__form input[type=file]', {
    name: `e2e-r80-${tag}.csv`,
    mimeType: 'text/csv',
    buffer: Buffer.from([
      '자산번호,시리얼,이름,무상 수리 만료',
      `${A},,${after},`, // 변경 — 이름
      `${B},SN-R80-${tag}-9,,`, // 충돌 — 자산번호만 맞고 시리얼이 다르다
      `${C},,,2026-13-01`, // 오류 — 날짜, 이름 칸이 비었다
    ].join('\n'), 'utf8'),
  })
  await page.click('.import__form button[type=submit]')
  await page.waitForURL(/\/ko\/import\/[0-9a-f-]{36}$/)

  const rows = page.locator('.import__table tbody tr')
  const changed = rows.filter({ hasText: A })
  await expect(changed.locator('.import__changes li')).toHaveText(`이름 ${before} → ${after}`)
  await expect(changed.locator('.import__changes b')).toHaveText('이름')
  const conflict = rows.filter({ hasText: B })
  await expect(conflict.locator('.import__why')).toContainText(`시리얼: 기존 SN-R80-${tag}-1 · 새 값 SN-R80-${tag}-9`)
  const dated = rows.filter({ hasText: C })
  await expect(dated.locator('.import__why--error')).toHaveText('날짜 칸 무상 수리 만료: YYYY-MM-DD 로 입력하십시오(받은 값: 2026-13-01).')
  // 이름 칸이 빈 행 — 자산번호는 한 번만
  const detail = (await dated.locator('td').nth(2).innerText()).split(C).length - 1
  expect(detail).toBe(1)
  await expect(page.locator('.import__table')).not.toContainText('serial')
  await expect(page.locator('.import__table')).not.toContainText(' name ')

  // ── 적용 결과의 충돌 목록도 열 이름 ──
  page.once('dialog', (d) => d.accept())
  await page.click('.import__apply button:has-text("적용")')
  await expect(page.locator('.page-head h1 .tag')).toHaveText('적용함', { timeout: 30_000 })
  const done = page.locator('.import__conflicts li').filter({ hasText: `SN-R80-${tag}-9` })
  await expect(done).toContainText(`시리얼: 기존 SN-R80-${tag}-1 · 새 값 SN-R80-${tag}-9`)
  await expect(done).not.toContainText('serial')

  expect(errors).toEqual([])
})
