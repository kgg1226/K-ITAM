import { randomBytes } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { watchErrors } from './helpers'

/**
 * 리뷰 R-77(QA 순회 2026-12-03 셋째 #1 · #2 · #9 · #10 · #11 · #14 · 덧붙임 3, 03-decisions 13-171 ④) — 조직 설정 묶음 화면의 어긋남.
 *
 * - 가 — 1280px 직무 표의 네 열이 가로 스크롤 없이 든다(오른쪽 칸을 정본 Ex09 폭으로).
 * - 나 — 분류 "이 분류의 자산" 표를 60자 이름이 밀지 않는다: 말줄임 · `title`, "사용 중" 꼬리표 한 줄.
 * - 다 — 같은 이름의 직무는 "같은 이름의 직무가 이미 있습니다."(이름 뒤에 조사를 붙이지 않는다).
 * - 라 — 속성 정의 안내 "아래 분류 목록에서 …", 빈 분류는 머리의 "속성 추가" 를 가리키고, 추가할 수 없는 사람에게는 "이 분류에는 속성이 없습니다." 한 문장.
 * - 마 — 키 칸 `pattern` · `maxLength`, 라벨 `maxLength`, api 거부 문구가 규칙을 다 말한다.
 * - 사 — 조직도 트리의 "0명" 이 긴 이름 줄에서도 한 줄.
 * - 바(조직 상세 "n명의 좌석 몫") 는 `u12e-org.spec.ts` 가 본다.
 *
 * 일반 사용자 계정은 이 테스트가 만든다 — 임시 비밀번호는 api 응답에서 받아 메모리에만 두고 찍지 않는다. 출처 IP 는 문서용 예약 대역
 * (RFC 5737) 198.51.100.30 ~ 89 — 다른 테스트의 대역과 겹치지 않는다. 메일 · 이름은 지어낸 것이다(03-decisions 13-150).
 */
const BASE = 'http://localhost:3000'
const blank = { serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null }
const KEY_RULE = '키는 영소문자로 시작하고 영소문자 · 숫자 · 밑줄로 30자까지 입력하십시오.'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), url).toBeLessThan(300)
  const text = await res.text()
  return (text ? JSON.parse(text) : {}) as T
}

/** 쓰이지 않은 분류 코드(영문 대문자 넷) */
async function freeCode(page: Page): Promise<string> {
  type Node = { code: string; children: Node[] }
  const used = new Set<string>()
  const walk = (ns: Node[]) => { for (const n of ns) { used.add(n.code); walk(n.children) } }
  walk((await (await page.request.get('/api/classification/classes')).json()) as Node[])
  const A = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  for (;;) {
    const c = Array.from(randomBytes(4), (b) => A[b % 26]).join('')
    if (!used.has(c)) return c
  }
}

/** 권한 그룹 없는 사용자 하나로 들어간 1280px 브라우저 — 비밀번호 변경까지 마친다 */
async function plainUser(browser: Browser, page: Page, tag: string) {
  const email = `e2e-r77-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 일반 사용자 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()

  const ip = `198.51.100.${30 + (Number.parseInt(tag, 16) % 60)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 테스트와 한 버킷을 나눠 429 를 받는다(R-81)
  const ctx = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, viewport: { width: 1280, height: 900 }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await ctx.newPage()
  const signIn = await ctx.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko/settings/attributes')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  // 비밀번호 변경 화면에도 메뉴가 보인다 — 주소로 넘어갔는지 본다(07-pitfalls 47)
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })
  return { ctx, user }
}

/** 감싸개가 가로로 넘치지 않는다 — 넘치면 오른쪽 열은 밀어야 보인다 */
async function fitsX(page: Page, selector: string) {
  return page.locator(selector).first().evaluate((el) => ({ scroll: el.scrollWidth, client: el.clientWidth }))
}

test('직무 표 — 1280px 에서 네 열이 가로 스크롤 없이 든다, 같은 이름은 "같은 이름의 직무가 이미 있습니다." (R-77 가 · 다)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  const tag = randomBytes(3).toString('hex')
  const name = `E2E 직무 R77 ${tag}`
  // 직무 만들기는 본문 없이 201 — id 는 목록에서 이름으로 찾는다
  await post(page, '/api/directory/job-roles', { name, cia: { c: 2, i: 2, a: 2 } })
  const roles = (await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]
  const roleId = roles.find((r) => r.name === name)!.id

  // 고르기 전(오른쪽 칸은 안내 한 줄)과 고른 뒤(수정 칸 · 기본 라이선스) 둘 다
  for (const url of ['/ko/settings/job-roles', `/ko/settings/job-roles?role=${roleId}`]) {
    await page.goto(url)
    await expect(page.locator('.role__table')).toBeVisible()
    if (url.includes('?role=')) await expect(page.locator('.role__table [aria-current="true"]')).toContainText(name)
    const { scroll, client } = await fitsX(page, '.role__scroll')
    expect(scroll, url).toBe(client)
    // 넷째 열 머리가 감싸개 안에 다 보인다
    const wrap = (await page.locator('.role__scroll').boundingBox())!
    const head = (await page.getByRole('columnheader', { name: '보안 등급 적용 자산' }).boundingBox())!
    expect(head.x + head.width, url).toBeLessThanOrEqual(wrap.x + wrap.width + 0.5)
  }

  // 다 — 이름 뒤에 조사를 붙이지 않는다(13-171 ④)
  const dup = await page.request.post('/api/directory/job-roles', { data: { name, cia: { c: 1, i: 1, a: 1 } } })
  expect(dup.status()).toBe(409)
  expect(((await dup.json()) as { message?: string }).message).toBe('같은 이름의 직무가 이미 있습니다.')
  expect(errors).toEqual([])
})

test('분류 · 속성 정의 · 조직도 — 긴 이름의 자산 표, 빈 분류의 말, 키 규칙, 트리 인원 한 줄 (R-77 나 · 라 · 마 · 사)', async ({ page, browser }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  const tag = randomBytes(3).toString('hex')

  // ── 나 — 끊을 곳 없는 60자 사람 이름 · 긴 자산 이름 ──
  const cls = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 긴 이름 분류 ${tag}`, code: await freeCode(page) })
  const holderName = `E2E${tag}${'가'.repeat(60 - 3 - tag.length)}`
  expect(holderName).toHaveLength(60)
  const holder = await post(page, '/api/directory/people', { email: `r77-holder-${tag}@example.com`, name: holderName, orgId: null, jobRoleId: null })
  const assetName = `E2E 긴 자산 이름 ${tag} 가나다라마바사 아자차카타파하 가나다라마바사 아자차카`
  const asset = await post(page, '/api/lifecycle/assets', { name: assetName, classId: cls.id, ...blank })
  await post(page, `/api/lifecycle/assets/${asset.id}/action`, { action: 'ASSIGN', holderId: holder.id })

  const { ctx, user } = await plainUser(browser, page, tag)
  try {
    const userErrors = watchErrors(user)
    for (const [who, p] of [['관리자', page], ['일반 사용자', user]] as const) {
      await p.goto(`/ko/settings/classification?class=${cls.id}`)
      const table = p.locator('.class-assets__table')
      await expect(table).toBeVisible()
      const { scroll, client } = await fitsX(p, '.class-assets__scroll')
      expect(scroll, who).toBe(client)
      const row = table.locator('tbody tr').first()
      // 이름은 한 줄 말줄임 — 전체 글은 title
      await expect(row.locator('td').nth(1)).toHaveAttribute('title', assetName)
      expect((await row.boundingBox())!.height, who).toBeLessThanOrEqual(44)
      // "사용 중" 꼬리표는 한 줄(줄 높이 20px)
      const chip = row.locator('.chip')
      await expect(chip).toHaveText('사용 중')
      expect((await chip.boundingBox())!.height, who).toBeLessThanOrEqual(22)
    }
    // 관리자는 사용자 이름을 본다 — 전체 글은 title
    await page.goto(`/ko/settings/classification?class=${cls.id}`)
    await expect(page.locator('.class-assets__table tbody tr').first().locator('td').nth(2)).toHaveAttribute('title', holderName)

    // ── 라 — 빈 분류의 말 ──
    const empty = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 빈 분류 ${tag}`, code: await freeCode(page) })
    await page.goto(`/ko/settings/attributes?classId=${empty.id}`)
    await expect(page.locator('.attr-def__empty')).toContainText("기본 속성 템플릿에서 가져오거나 화면 위 '속성 추가' 로 첫 속성을 추가하십시오.")
    await expect(page.locator('.attr-def__empty')).not.toContainText('아래에서')

    await user.goto(`/ko/settings/attributes?classId=${empty.id}`)
    // 사용 안내(속성 추가 순서)는 수정 권한이 있을 때만(R-137)
    await expect(user.getByRole('region', { name: '속성 정의 사용 안내' })).toHaveCount(0)
    await expect(user.locator('.attr-def__empty > p')).toHaveText('이 분류에는 속성이 없습니다.')
    expect(userErrors).toEqual([])
  } finally {
    await ctx.close()
  }

  // ── 마 — 키 · 라벨 칸이 미리 막고, api 는 규칙을 다 말한다 ──
  const target = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 키 규칙 ${tag}`, code: await freeCode(page) })
  await page.goto(`/ko/settings/attributes?classId=${target.id}&new=1`)
  const key = page.locator('#key')
  await expect(key).toHaveAttribute('pattern', '[a-z][a-z0-9_]{0,29}')
  await expect(key).toHaveAttribute('maxlength', '30')
  await expect(page.locator('#label')).toHaveAttribute('maxlength', '60')
  await expect(page.locator('#key-help')).toHaveText(KEY_RULE)
  await key.fill('메모리')
  expect(await key.evaluate((el: HTMLInputElement) => el.validity.patternMismatch)).toBe(true)
  await key.fill('memory_gb')
  expect(await key.evaluate((el: HTMLInputElement) => el.validity.valid)).toBe(true)
  for (const bad of ['메모리', `a${'b'.repeat(30)}`, '1memory']) {
    const res = await page.request.post('/api/classification/attr-defs', {
      data: { classId: target.id, key: bad, label: `E2E 라벨 ${tag}`, type: 'text', required: false, options: null },
    })
    expect(res.status(), bad).toBe(400)
    expect(((await res.json()) as { message?: string }).message, bad).toBe(KEY_RULE)
  }

  // ── 사 — 조직도 트리의 인원이 긴 이름 줄에서도 한 줄 ──
  // 나무 목록(13-192, 리뷰 R-109)부터 긴 이름은 꺾지 않고 한 줄 말줄임(전체는 title) — 인원 칸은 칸 머리 아래 제자리에 한 줄
  const orgName = `E2E 이름이 아주 긴 조직 ${tag} 플랫폼 운영 지원 본부 인프라 파트`
  await post(page, '/api/directory/orgs', { parentId: null, name: orgName })
  await page.goto('/ko/settings/org')
  const item = page.getByRole('treeitem', { name: new RegExp(`^${orgName} 0명$`) })
  const count = item.locator('.tree__val')
  await expect(count).toHaveText('0명')
  const label = item.locator('.tree__label')
  await expect(label).toHaveAttribute('title', orgName)
  expect(await label.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true)
  expect(await label.evaluate((el) => el.getClientRects().length)).toBe(1)
  expect(await count.evaluate((el) => el.getClientRects().length)).toBe(1)
  expect(errors).toEqual([])
})
