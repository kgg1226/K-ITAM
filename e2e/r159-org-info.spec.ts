import { randomBytes, randomInt } from 'node:crypto'
import { expect, test, type Browser, type Page } from '@playwright/test'
import { overflowsX, uniqueTag, watchErrors } from './helpers'

/**
 * 리뷰 R-159 — 조직도 인포그래픽형(03-decisions 13-234, 기준 그림 `mockup/pages-info-1212/OrgInfo.png`).
 * 공용 시험 DB 에서 돈다 — 회사 전체 값은 다른 시험의 조직도 함께 세므로 비율의 분모는 단언하지 않고 이 시험의 조직 값만 본다.
 * 캡처는 빈 DB 전용 `r159-org-empty.spec.ts`(E2E_EMPTY_DB=1)가 찍는다(리뷰 207 캡처 원칙).
 * - 최고 관리자 — 조직도 줄마다 인원 막대, 상세의 조직장 줄 · 숫자 카드 셋(구성원 · 보유 자산 · 소프트웨어 월간 비용) · 소속 막대.
 * - 임직원 조회(1)만 — 보유 자산 · 비용 카드가 빠지고 구성원 카드 하나(`asset.holder` · `cost.dashSoftware` 일반 기본값 숨김).
 * - 임직원 · 자산 · 비용 조회(1) — 세 카드.
 * 출처 IP 는 문서용 예약 대역 203.0.113.1 ~ 6(다른 시험과 겹치지 않음). 이름은 지어낸 값, 메일은 example.com.
 */
const BASE = 'http://localhost:3000'

async function post<T = { id: string }>(page: Page, url: string, data: unknown): Promise<T> {
  const res = await page.request.post(url, { data })
  expect([200, 201, 204], `${url} ${res.status()}`).toContain(res.status())
  const text = await res.text()
  return (text ? JSON.parse(text) : null) as T
}

/** 이 시험의 조직 — 본부(직속 1 · 조직장) 아래 팀 둘(가 팀 2명 · 나 팀 1명 + 퇴사 1명), 자산은 가 팀 한 사람에게 하나 */
async function fixture(page: Page, tag: string) {
  const top = await post(page, '/api/directory/orgs', { parentId: null, name: `예시 본부 ${tag}` })
  const a = await post(page, '/api/directory/orgs', { parentId: top.id, name: `예시 가팀 ${tag}` })
  const b = await post(page, '/api/directory/orgs', { parentId: top.id, name: `예시 나팀 ${tag}` })
  const add = (n: string, orgId: string) => post<{ id: string }>(page, '/api/directory/people', { email: `e2e-r159-${tag}-${n}@example.com`, name: `예시 ${n} ${tag}`, orgId, jobRoleId: null })
  const lead = await add('lead', top.id)
  const a1 = await add('a1', a.id)
  await add('a2', a.id)
  await add('b1', b.id)
  const gone = await add('b2', b.id)
  const cur = ((await (await page.request.get('/api/directory/people')).json()) as { id: string; version: number }[]).find((p) => p.id === gone.id)!
  expect((await page.request.patch(`/api/directory/people/${gone.id}`, { data: { version: cur.version, status: 'LEFT', retainUntil: '2999-01-01' } })).status()).toBe(204)
  const orgNow = ((await (await page.request.get('/api/directory/orgs')).json()) as { id: string; version: number }[]).find((o) => o.id === top.id)!
  expect((await page.request.patch(`/api/directory/orgs/${top.id}`, { data: { version: orgNow.version, name: `예시 본부 ${tag}`, headId: lead.id } })).status()).toBe(204)
  const asset = await post(page, '/api/lifecycle/assets', {
    name: `예시 노트북 ${tag}`, classId: null, serial: null, attrs: {}, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
  await post(page, `/api/lifecycle/assets/${asset.id}/action`, { action: 'ASSIGN', holderId: a1.id })
  return { top: top.id, a: a.id, name: `예시 본부 ${tag}`, lead: `예시 lead ${tag}`, aName: `예시 가팀 ${tag}`, bName: `예시 나팀 ${tag}` }
}

async function login(browser: Browser, page: Page, tag: string, levels: Record<string, number> | null, slot: 0 | 1 | 2) {
  const email = `e2e-r159-user-${tag}@example.com`
  const person = await post(page, '/api/directory/people', { email, name: `E2E 조직도 열람 ${tag}`, orgId: null, jobRoleId: null })
  const granted = await post<{ userId: string; tempPassword: string | null }>(page, '/api/admin/accounts', { personId: person.id })
  expect(granted.tempPassword).toBeTruthy()
  const group = levels ? await post(page, '/api/admin/groups', { id: null, name: `E2E 조직도 열람 ${tag}`, description: null, levels, memberIds: [granted.userId], reason: 'e2e R-159' }) : null
  // 로그인마다 다른 주소 묶음 — 한 시험 안 세 번의 로그인이 같은 속도 제한 버킷에 들지 않는다
  const ip = `203.0.113.${(slot === 0 ? 1 : 4) + randomInt(3)}`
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
      await page.request.post('/api/admin/groups', { data: { id: group.id, name: `E2E 조직도 열람 ${tag}`, description: null, levels, memberIds: [], reason: 'e2e R-159 정리' } })
      await page.request.delete('/api/admin/groups', { data: { id: group.id, reason: 'e2e R-159 정리' } })
    }
  }
  return { user, cleanup }
}

const side = (page: Page) => page.getByRole('region', { name: '조직 상세' })
const fig = (page: Page, label: string) => side(page).locator('.org-fig').filter({ has: page.locator('dt, .org-fig__label', { hasText: new RegExp(`^${label}$`) }) })

test('조직도 — 줄마다 인원 막대, 상세의 조직장 줄 · 숫자 카드 셋 · 소속 막대, 1280 · 390px (R-159)', async ({ page }) => {
  test.setTimeout(120_000)
  const errors = watchErrors(page)
  const tag = uniqueTag(5)
  const f = await fixture(page, tag)

  await page.setViewportSize({ width: 1280, height: 1000 })
  await page.goto(`/ko/settings/org?org=${f.top}`)
  // 조직도 — 막대 안내, 줄마다 막대(값 글자와 같은 수라 읽기 도구에는 숨김), 고른 줄
  await expect(page.locator('.tree__note')).toHaveText('막대 길이 = 하위 조직 포함 인원 · 퇴사자 제외')
  const row = page.getByRole('treeitem', { name: new RegExp(`^${f.name} 4명$`) })
  await expect(row).toHaveAttribute('aria-current', 'true')
  await expect(row.locator('.tree__bar i')).toHaveCount(1)
  await expect(row.locator('.tree__bar')).toHaveAttribute('aria-hidden', 'true')

  const head = side(page).getByRole('region', { name: f.name })
  await expect(head.locator('.org-head__lead')).toHaveText(`예조직장${f.lead}`)
  // 구성원 — 하위 포함 · 퇴사자 제외 4명(13-44), 바로 속한 사람 1명, 회사 전체 대비 막대
  const members = fig(page, '구성원')
  await expect(members.getByRole('link', { name: '4명' })).toHaveAttribute('href', `/ko/people?orgId=${f.top}&status=CURRENT`)
  await expect(members.getByRole('img')).toHaveAttribute('aria-label', /^구성원 — 회사 전체 \d+명 가운데 4명$/)
  await expect(members.locator('.org-fig__sub')).toHaveText(/^회사의 \d+% · 바로 속한 사람 1명$/)
  const assets = fig(page, '보유 자산')
  await expect(assets.getByRole('link', { name: '1대' })).toHaveAttribute('href', `/ko/assets?orgId=${f.top}`)
  await expect(assets.locator('.org-fig__sub')).toHaveText(/^회사의 \d+% · 하위 조직 포함$/)
  const cost = side(page).getByRole('region', { name: '소프트웨어 월간 비용' })
  await expect(cost.locator('.org-fig__num')).toHaveText(/^₩[\d,]+$/)
  await expect(cost.locator('.org-fig__sub')).toHaveText(/하위 조직 포함 4명의 시트 몫$/)
  await expect(side(page).locator('.org-fig')).toHaveCount(3)

  // 소속 — 하위 조직마다 하위 포함 인원(인원 순) · 직속은 끝
  const split = side(page).locator('.org-split')
  await expect(split.locator('.org-split__title')).toHaveText('구성원 4명의 소속')
  await expect(split.getByRole('img')).toHaveAttribute('aria-label', `구성원의 소속 — ${f.aName} 2명 50%, ${f.bName} 1명 25%, 직속 1명 25%`)
  await expect(split.locator('.org-split__bar span')).toHaveCount(3)
  await expect(split.locator('.org-split__legend li')).toHaveText([`${f.aName} 2명 50%`, `${f.bName} 1명 25%`, '직속 1명 25%'])
  expect(await overflowsX(page)).toBe(false)

  // 하위 조직이 없는 조직 — 막대 대신 한 줄(시안 README 조직도)
  await page.goto(`/ko/settings/org?org=${f.a}`)
  await expect(side(page).locator('.org-split__empty')).toHaveText('하위 조직이 없습니다')
  await expect(side(page).locator('.org-split__bar')).toHaveCount(0)

  await page.setViewportSize({ width: 390, height: 900 })
  await page.goto(`/ko/settings/org?org=${f.top}`)
  await expect(fig(page, '구성원')).toBeVisible()
  expect(await overflowsX(page)).toBe(false)
  expect(errors).toEqual([])
})

test('권한 — 임직원 조회만이면 구성원 카드 하나, 자산 · 비용 조회가 있으면 세 카드 (R-159)', async ({ page, browser }) => {
  test.setTimeout(180_000)
  const tag = uniqueTag(5)
  const f = await fixture(page, tag)

  const only = await login(browser, page, `${tag}d`, { directory: 1 }, 0)
  try {
    await only.user.setViewportSize({ width: 1280, height: 1000 })
    await only.user.goto(`/ko/settings/org?org=${f.top}`)
    await expect(fig(only.user, '구성원').getByRole('link', { name: '4명' })).toBeVisible()
    await expect(side(only.user).locator('.org-fig')).toHaveCount(1)
    await expect(side(only.user).getByRole('region', { name: '소프트웨어 월간 비용' })).toHaveCount(0)
    await expect(side(only.user).getByRole('button', { name: '수정' })).toHaveCount(0)
    expect(await overflowsX(only.user)).toBe(false)
  } finally {
    await only.cleanup()
  }

  const full = await login(browser, page, `${tag}f`, { directory: 1, asset: 1, cost: 1 }, 1)
  try {
    await full.user.goto(`/ko/settings/org?org=${f.top}`)
    await expect(side(full.user).locator('.org-fig')).toHaveCount(3)
    await expect(fig(full.user, '보유 자산').getByRole('link', { name: '1대' })).toBeVisible()
  } finally {
    await full.cleanup()
  }
})
