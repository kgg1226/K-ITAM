import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Page } from '@playwright/test'
import { overflowsX, softwareNamed, watchErrors, uniqueTag } from './helpers'

/**
 * 한 화면 안의 상자(03-decisions 13-63 · 13-117 ~ 13-119, 리뷰 R-47 — rulebook 04-ui "한 화면 안의 상자").
 *
 * - 넓은 화면 — 요약은 테두리 없는 한 줄 띠, 필터 버튼 줄과 선택 칸 · 검색 줄(접는 버튼 없음). 소프트웨어 목록의 할당 칸은 고른 뒤에만.
 *   계정 목록에는 요약 띠가 없다(필터 버튼이 같은 숫자를 보인다).
 * - 390px — 고르기 칸은 "거르기 n" 단추(`<details>`) 안으로 접히고, 고른 조건이 있으면 펼친 채 열린다. 검색 칸은 접히지 않는다. 가로로 밀리지 않는다.
 * - **권한 없이 `?new=1` 을 열면 추가 칸을 그리지 않는다**(13-119) — 임직원 추가 · 속성 추가. 주 단추도 없다.
 *
 * 권한 없는 계정은 이 테스트가 만든다 — 관리자가 임직원 한 명에게 계정 생성으로 계정을 만들고(임시 비밀번호는 api 응답에서 받아
 * 메모리에만 둔다 · 찍지 않는다), 새 비밀번호도 테스트 안에서 만들어 쓰고 버린다. 출처 IP 는 문서용 예약 대역(RFC 5737)
 * 192.0.2.100 ~ 199 — access.spec 의 192.0.2.30 ~ 60 과 겹치지 않는다.
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect(res.status(), `${url} ${await res.text()}`).toBeLessThan(300)
  return (await res.json()) as T
}

/** 쓰이지 않은 분류 코드(대문자 4자 — `classification/rules.ts`). 쌓인 DB 에서 겹치면 서버가 막는다 */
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

test('넓은 화면 — 요약 띠 · 필터 줄, 접는 단추 없음, 할당 칸은 고른 뒤에만, 계정 목록엔 띠가 없다 (R-47 · 13-117 · 13-118)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 1280, height: 900 })
  // 이름으로 찾아 다시 쓴다 — 돌릴 때마다 새로 만들면 쌓인다(리뷰 R-104)
  const name = 'E2E 상자 고정'
  await softwareNamed(page, name)

  await page.goto(`/ko/software?view=table&q=${encodeURIComponent(name)}`)
  // 요약 띠 — 테두리 없는 한 줄(--hover 바탕)
  const band = page.getByRole('region', { name: '소프트웨어 요약' })
  await expect(band).toBeVisible()
  expect(await band.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px')
  // 필터 줄 — 필터 버튼 · 종류 · 검색, 넓은 화면에는 접는 버튼이 없다
  const bar = page.locator('.filter-bar')
  await expect(bar.getByRole('navigation', { name: '소프트웨어' })).toBeVisible()
  await expect(bar.locator('#type')).toBeVisible()
  await expect(bar.locator('#q')).toBeVisible()
  await expect(bar.locator('.filter-fold__toggle')).toBeHidden()
  expect(await bar.evaluate((el) => getComputedStyle(el).borderTopWidth)).toBe('0px')
  // 선택 칸 · 검색은 한 줄, 필터 버튼은 그 바로 윗줄 — 보안 검토 칸(13-285 ③ · 리뷰 R-239)이 더해져 1280px 에서는 두 줄이고 그보다 늘지 않는다
  const bottom = async (sel: string) => { const b = (await bar.locator(sel).boundingBox())!; return b.y + b.height }
  const typeBottom = await bottom('#type')
  for (const sel of ['#review', '#q']) expect(Math.abs((await bottom(sel)) - typeBottom), sel).toBeLessThanOrEqual(1)
  const navBox = (await bar.getByRole('navigation', { name: '소프트웨어' }).boundingBox())!
  const formBox = (await bar.locator('.filter-bar__form').boundingBox())!
  expect(formBox.y - (navBox.y + navBox.height)).toBeLessThanOrEqual(8)

  // 할당 칸은 소프트웨어를 고른 뒤에만(13-63 원칙 ③) — 고르기 전에는 표가 줄 전체를 쓴다
  await expect(page.locator('#assign-panel')).toHaveCount(0)
  const row = page.locator('.software__table tbody tr').filter({ hasText: name })
  await row.locator('.software__open').click()
  await page.waitForURL(/assign=/)
  await expect(page.locator('#assign-panel')).toBeVisible()

  // 계정 목록 — 요약 띠 없이 필터 버튼이 건수를 보인다(13-117)
  await page.goto('/ko/accounts?view=all')
  await expect(page.locator('.summary-band')).toHaveCount(0)
  await expect(page.getByRole('navigation', { name: '소프트웨어 계정' }).getByRole('link', { name: /확인 필요/ })).toBeVisible()
  expect(errors).toEqual([])
})

test('390px — 고르기 칸은 "필터 n" 으로 접히고, 고른 조건이 있으면 펼친 채 · 가로로 밀리지 않는다 (13-118)', async ({ page }) => {
  const errors = watchErrors(page)
  await page.setViewportSize({ width: 390, height: 844 })

  await page.goto('/ko/assets')
  const fold = page.locator('.filter-fold')
  // 체크 펼침 목록도 `<details>` 라 바로 아래 단추만 잡는다
  const toggle = fold.locator('> summary')
  await expect(toggle).toBeVisible()
  await expect(toggle).toHaveText('필터')
  await expect(fold).not.toHaveAttribute('open', '')
  await expect(page.locator('#warranty')).toBeHidden()
  // 검색 칸 · 필터 버튼은 접지 않는다
  await expect(page.locator('.filter-bar #q')).toBeVisible()
  await expect(page.getByRole('navigation', { name: '운영 상태' })).toBeVisible()
  await toggle.click()
  await expect(page.locator('#warranty')).toBeVisible()
  expect(await overflowsX(page)).toBe(false)

  // 고른 조건이 있으면 처음부터 펼친다 — 걸린 조건이 숨지 않게. 단추 글에 고른 칸 수(읽기 프로그램에는 "고른 조건 1개")
  await page.goto('/ko/assets?warranty=month')
  await expect(page.locator('.filter-fold')).toHaveAttribute('open', '')
  await expect(page.locator('.filter-fold > summary')).toHaveAccessibleName(/필터\s*선택한 조건 1개/)
  await expect(page.locator('#warranty')).toBeVisible()
  await expect(page.locator('#warranty')).toHaveValue('month')
  expect(await overflowsX(page)).toBe(false)

  // 다른 목록도 밀리지 않는다 — 띠 · 필터 줄이 있는 곳
  for (const path of ['/ko/software', '/ko/accounts', '/ko/costs', '/ko/contracts', '/ko/eol', '/ko/settings/login-log', '/ko/people', '/ko/settings/changes']) {
    await page.goto(path)
    expect(await overflowsX(page), path).toBe(false)
  }
  expect(errors).toEqual([])
})

test('권한 없이 ?new=1 — 임직원 추가 · 속성 추가 칸과 주 단추를 그리지 않는다 (13-119)', async ({ page, browser }) => {
  const tag = uniqueTag(6)

  // 관리자에게는 주 단추와 칸이 있다
  await page.goto('/ko/people')
  await page.getByRole('link', { name: '임직원 추가' }).click()
  await page.waitForURL(/new=1/)
  await expect(page.getByRole('region', { name: '임직원 추가' })).toBeVisible()
  await page.getByRole('region', { name: '임직원 추가' }).getByRole('link', { name: '임직원 추가 닫기' }).click()
  await expect(page.getByRole('region', { name: '임직원 추가' })).toHaveCount(0)

  const cls = await post(page, '/api/classification/classes', { parentId: null, name: `E2E 상자 분류 ${tag}`, code: await freeCode(page) })
  await page.goto(`/ko/settings/classification?class=${cls.id}&attr=new`)
  await expect(page.getByRole('region', { name: '속성 추가' })).toBeVisible()

  // 권한 없는 계정 — 계정 생성으로 만든 USER(권한 그룹 없음)
  const person = await post(page, '/api/directory/people', {
    email: `e2e-r47-${tag}@example.com`, name: `E2E 상자 사람 ${tag}`, orgId: null, jobRoleId: null,
  })
  const granted = await post<{ tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()

  const ip = `192.0.2.${100 + randomInt(100)}`
  // 비밀번호 변경도 IP 마다 센다(10초 3회) — 헤더 없는 문맥은 다른 테스트와 한 버킷을 나눠 429 를 받는다(R-81)
  const other = await browser.newContext({ baseURL: BASE, storageState: { cookies: [], origins: [] }, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
  const user = await other.newPage()
  const signIn = await other.request.post('/api/auth/sign-in/email', {
    headers: { 'x-real-ip': ip, origin: BASE, 'content-type': 'application/json' },
    data: { email: `e2e-r47-${tag}@example.com`, password: granted.tempPassword },
  })
  expect(signIn.status()).toBe(200)
  // 처음 들어오면 비밀번호를 바꾼다 — 새 비밀번호도 이 테스트 안에서만 쓴다
  const next = `${randomBytes(12).toString('base64url')}Aa1!`
  await user.goto('/ko/people')
  await user.waitForURL(/\/password$/)
  await user.fill('#cur', granted.tempPassword!)
  await user.fill('#new', next)
  await user.fill('#again', next)
  await user.click('button[type=submit]')
  // 비밀번호 변경 화면에도 메뉴가 보인다 — 메뉴만으로는 넘어갔는지 알 수 없다(07-pitfalls 47). 주소로 본다
  await user.waitForURL((u) => !u.pathname.includes('/password'), { timeout: 20_000 })

  const people = await user.goto('/ko/people?new=1')
  expect(people?.status()).toBe(200)
  await expect(user.getByRole('heading', { level: 1 })).toContainText('임직원')
  await expect(user.getByRole('link', { name: '임직원 추가' })).toHaveCount(0)
  await expect(user.getByRole('region', { name: '임직원 추가' })).toHaveCount(0)
  await expect(user.locator('#email')).toHaveCount(0)

  const attrs = await user.goto(`/ko/settings/classification?class=${cls.id}&attr=new`)
  expect(attrs?.status()).toBe(200)
  await expect(user.getByRole('link', { name: '속성 추가' })).toHaveCount(0)
  await expect(user.getByRole('region', { name: '속성 추가' })).toHaveCount(0)
  await other.close()
})
