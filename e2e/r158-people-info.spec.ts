import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-158 — 임직원 목록 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/PeopleInfo.png`).
 * 공용 테스트 DB 에서 돈다 — 다른 테스트의 임직원도 함께 보이므로 숫자는 표의 줄과 맞는지로 본다. 캡처는 빈 DB 전용
 * `r158-people-empty.spec.ts`(E2E_EMPTY_DB=1)가 찍는다(리뷰 207 캡처 원칙).
 * - 최고 관리자 — 세 카드(재직 상태 · 직무 · 조직별 재직자)와 목록 카드. 거르기를 해도 카드 값은 전체 그대로, 조직 칩은 그 조직의 재직자로 거른다.
 * - 임직원 조회(1)만 — 직무 카드 · 보유 자산 줄이 빠진다(`person.job` · `asset.holder` 일반 기본값 숨김, 07-permissions).
 * - 임직원 · 직무 · 자산 조회(1) — 직무 카드 · 보유 자산 줄이 보인다. 권한 그룹 없는 사용자 — 임직원 목록은 누구나 보므로(canReadDirectory)
 *   재직 상태 · 조직 카드는 보이고, 직무 카드 · 보유 자산 줄은 없다. 메일은 이름 칸 둘째 줄(R-379).
 * 출처 IP 는 문서용 예약 대역 198.51.100.90 ~ 99(다른 테스트와 겹치지 않음). 이름은 지어낸 값, 메일은 example.com.
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 이 테스트의 조직 하나 — 재직 둘(하나는 자산 하나 · 직무 있음, 하나는 직무 없음) · 휴직 하나 */
async function fixture(page: Page, tag: string) {
  const org = await post(page, '/api/directory/orgs', { parentId: null, name: `예시 R158팀 ${tag}` })
  await post(page, '/api/directory/job-roles', { name: `예시 직무 ${tag}`, cia: { c: 1, i: 1, a: 1 } })
  const role = ((await (await page.request.get('/api/directory/job-roles')).json()) as { id: string; name: string }[]).find((r) => r.name === `예시 직무 ${tag}`)!
  const a = await post(page, '/api/directory/people', { email: `e2e-r158-${tag}-a@example.com`, name: `예시 가람 ${tag}`, orgId: org.id, jobRoleId: role.id, title: '선임' })
  await post(page, '/api/directory/people', { email: `e2e-r158-${tag}-b@example.com`, name: `예시 나래 ${tag}`, orgId: org.id, jobRoleId: null })
  const c = await post<{ id: string; version: number }>(page, '/api/directory/people', { email: `e2e-r158-${tag}-c@example.com`, name: `예시 다온 ${tag}`, orgId: org.id, jobRoleId: role.id })
  const leave = await page.request.patch(`/api/directory/people/${c.id}`, { data: { version: c.version ?? 1, status: 'ON_LEAVE' } })
  expect(leave.status()).toBe(204)
  const asset = await post(page, '/api/lifecycle/assets', {
    name: `예시 노트북 ${tag}`, classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await post(page, `/api/lifecycle/assets/${asset.id}/action`, { action: 'ASSIGN', holderId: a.id })
  return { org: org.id, a: `예시 가람 ${tag}` }
}

async function login(browser: Browser, page: Page, tag: string, levels: Record<string, number> | null, slot: 0 | 1 | 2) {
  const email = `e2e-r158-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 임직원 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  const group = levels ? await post(page, '/api/admin/groups', { id: null, name: `E2E 임직원 열람 ${tag}`, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-158' }) : null
  // 로그인마다 다른 주소 묶음 — 한 테스트 안 세 번의 로그인이 같은 속도 제한 버킷에 들지 않는다
  const ip = `198.51.100.${90 + slot * 3 + randomInt(3)}`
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
      await page.request.post('/api/admin/groups', { data: { id: group.id, name: `E2E 임직원 열람 ${tag}`, description: null, levels, memberIds: [], reason: 'e2e R-158 정리' } })
      await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-158 정리' } })
    }
  }
  return { user, cleanup }
}

const card = (page: Page, name: string) => page.getByRole('region', { name, exact: true })
const rows = (page: Page) => page.locator('.people__table tbody tr')

/** 목록은 한 쪽 50명이다(R-280) — 표의 줄을 모두 세는 곳은 한 쪽을 가장 크게 연다 */
const ALL = '/ko/people?size=500'

/** 재직 상태 카드 — 합계 · 큰 숫자 · 그림의 글자 값이 표의 줄과 같다(거르기 없는 목록을 `ALL` 로 열고 부른다) */
async function statusMatchesTable(page: Page) {
  const total = await rows(page).count()
  const status = card(page, '재직 상태')
  await expect(status.locator('.info-card__note')).toHaveText(`${total}명`)
  const counts = await Promise.all(['재직', '휴직', '퇴사'].map((s) => page.locator('.people__state', { hasText: new RegExp(`^${s}$`) }).count()))
  await expect(status.locator('.info-card__big')).toHaveText(String(counts[0]))
  await expect(status.getByRole('img')).toHaveAttribute('aria-label', `재직 상태 — 재직 ${counts[0]}, 휴직 ${counts[1]}, 퇴사 ${counts[2]}`)
  // 사람 수와 관계없이 쌓인 게이지 하나(13-251 — 점을 없앰)
  await expect(status.locator('.people-fig__ratio span')).toHaveCount(counts.filter((n) => n > 0).length)
  await expect(status.locator('.people-fig__legend')).toHaveText(`재직 ${counts[0]}명휴직 ${counts[1]}명퇴사 ${counts[2]}명`)
  return { total, active: counts[0], left: counts[2] }
}

test('임직원 목록 — 세 카드와 목록 카드, 거르기와 무관한 카드 값, 조직 칩으로 거르기 · 1280 · 390px (R-158)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const f = await fixture(page, tag)

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(ALL)
  const { total, active, left } = await statusMatchesTable(page)

  const job = card(page, '직무')
  await expect(job.locator('.info-card__note')).toHaveText(`재직자 ${active}명 기준`)
  await expect(job.getByRole('img')).toHaveAttribute('aria-label', /^재직자 직무 — .+ \d+명/)
  // 직무 없는 재직자가 있으니(이 테스트의 나래) 회색 "직무 없음" 이 맨 끝에
  await expect(job.locator('.people-fig__job').last()).toHaveText('직무 없음')
  expect(await job.locator('.people-fig__jobs > li').count()).toBeLessThanOrEqual(8)
  // 순위별 여섯 색이 아니라 한 색(--c1), "직무 없음" 은 회색(--cg) — 03-decisions 13-414, 리뷰 R-369
  const tones = await job.locator('.people-fig__track i').evaluateAll((l) => l.map((e) => (e as HTMLElement).style.background))
  expect(tones.at(-1)).toBe('var(--cg)')
  expect(new Set(tones.filter((t) => t !== 'var(--cg)'))).toEqual(new Set(['var(--c1)']))

  const org = card(page, '조직별 재직자')
  await expect(org.locator('.info-card__note')).toHaveText('하위 조직 포함')
  expect(await org.locator('.people-fig__chip').count()).toBeLessThanOrEqual(10)
  await expect(org.locator('.info-card__foot')).toHaveText(/^보유 자산 \d+대 · 자산 없는 재직자 \d+명$/)
  // 칩 숫자는 하위 조직 포함(13-235) — 상위 · 하위 조직이 함께 나오므로 합은 재직자 수와 같지 않다. 숫자 하나하나는 퇴사 제외 인원 이하
  for (const t of await org.locator('.people-fig__chip b').allTextContents()) expect(Number(t)).toBeLessThanOrEqual(total - left)

  // 목록 카드 — 제목 · 건수, 상태 꼬리표, 보유 자산 작은 칸
  const list = card(page, '임직원 목록')
  await expect(list.locator('.people__table')).toBeVisible()
  await expect(list.locator('.pager__sum')).toHaveText(`${total}건 중 1–${total}`)
  const rowA = rows(page).filter({ hasText: f.a })
  await expect(rowA.locator('.people__state')).toHaveText('재직')
  // 보유 자산은 숫자만(13-251 — 작은 칸을 없앰)
  await expect(rowA.locator('.people__held i')).toHaveCount(0)
  await expect(rowA.locator('.people__held')).toHaveText('1')
  expect(await overflowsX(page)).toBe(false)

  // 거르기 — 이 테스트의 조직 재직자만 남고, 카드 값은 그대로(전체 기준)
  await page.goto(`/ko/people?orgId=${f.org}&status=ACTIVE`)
  await expect(rows(page)).toHaveCount(2)
  await expect(card(page, '재직 상태').locator('.info-card__note')).toHaveText(`${total}명`)
  await expect(card(page, '임직원 목록').locator('.pager__sum')).toHaveText('2건 중 1–2')

  // 칩을 누르면 그 조직(하위 포함)의 퇴사 제외 인원으로 거른다 — 칩 숫자 = 거른 목록 인원(13-235). 지금 거른 조직 칩은 aria-current
  await page.goto('/ko/people')
  const first = org.locator('a.people-fig__chip').first()
  const href = await first.getAttribute('href')
  expect(href).toMatch(/^\/ko\/people\?.*orgId=[^&]+/)
  expect(href).toContain('status=CURRENT')
  const n = Number(await first.locator('b').textContent())
  await first.click()
  await page.waitForURL(/orgId=/)
  await expect(card(page, '조직별 재직자').locator('a.people-fig__chip[aria-current="true"]')).toHaveCount(1)
  await expect(page.locator('#status')).toHaveValue('CURRENT')
  await expect(card(page, '임직원 목록').locator('.pager__sum')).toHaveText(new RegExp(`^${n}건 중 `))

  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto('/ko/people')
  await expect(card(page, '재직 상태')).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})

test('권한 — 임직원 조회만이면 직무 카드 · 보유 자산 줄 없음, 직무 · 자산 조회가 있으면 보임, 권한 그룹이 없어도 같은 세 카드에서 직무 카드만 빠짐 (R-158)', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const tag = uniqueTag(5)
  await fixture(page, tag)

  const only = await login(browser, page, `${tag}d`, { directory: 1 }, 0)
  try {
    await only.user.setViewportSize({ width: 1280, height: 1000 })
    await only.user.goto(ALL)
    await statusMatchesTable(only.user)
    await expect(card(only.user, '직무')).toHaveCount(0)
    await expect(card(only.user, '조직별 재직자')).toBeVisible()
    await expect(card(only.user, '조직별 재직자').locator('.info-card__foot')).toHaveCount(0)
    await expect(only.user.locator('.people__held')).toHaveCount(0)
    // 메일은 열이 아니라 이름 칸 둘째 줄(R-379) — 조회 권한이면 줄마다 보인다
    await expect(only.user.locator('.people__table th', { hasText: '이메일' })).toHaveCount(0)
    expect(await only.user.locator('.people__table td .people__mail').count()).toBeGreaterThan(0)
    expect(await overflowsX(only.user)).toBe(false)
  } finally {
    await only.cleanup()
  }

  const full = await login(browser, page, `${tag}f`, { directory: 1, job_grade: 1, asset: 1 }, 1)
  try {
    await full.user.goto('/ko/people')
    await expect(card(full.user, '직무').getByRole('img')).toHaveAttribute('aria-label', /^재직자 직무 — /)
    await expect(card(full.user, '조직별 재직자').locator('.info-card__foot')).toHaveText(/^보유 자산 \d+대 · 자산 없는 재직자 \d+명$/)
  } finally {
    await full.cleanup()
  }

  // 임직원 목록은 누구나 본다(canReadDirectory) — 그룹이 없으면 메일 · 직무 · 보유 자산이 모두 숨김(일반 기본값)
  const plain = await login(browser, page, `${tag}p`, null, 2)
  try {
    await plain.user.goto(ALL)
    await statusMatchesTable(plain.user)
    await expect(card(plain.user, '직무')).toHaveCount(0)
    await expect(card(plain.user, '조직별 재직자').locator('.info-card__foot')).toHaveCount(0)
    await expect(plain.user.locator('.people__table th', { hasText: '이메일' })).toHaveCount(0)
    // 메일이 비공개이면 둘째 줄을 그리지 않는다(R-379)
    await expect(plain.user.locator('.people__table .people__mail')).toHaveCount(0)
  } finally {
    await plain.cleanup()
  }
})
