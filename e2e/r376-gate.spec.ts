import { expect, test, type APIRequestContext, type APIResponse } from '@playwright/test'
import { readFileSync } from 'node:fs'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { ADMIN } from './helpers'

/**
 * 요청 입구 검사의 적용 범위(07-permissions-session "요청 입구 검사의 적용 범위", 03-decisions 13-420 · 리뷰 R-376).
 *
 * 다섯 규칙(IP 자동 차단 · 허용 IP · 세션의 8시간 제한 · 비밀번호 변경 강제 · 꺼진 기능)을 **운영 빌드에 요청을 보내** 하나씩 본다.
 * 규칙마다 기준 주소(`/ko/…`)가 규칙대로 막히는지, 그리고 기준 주소와 다른 모양의 화면 주소(SHAPES)가 화면을 열지 않는지 본다 —
 * 상태가 200 이 아니고 본문에 화면의 자료가 없어야 한다. 출처 IP 는 문서용 예약 대역(RFC 5737)만 쓴다.
 */
const BASE = 'http://localhost:3000'
const STATE = 'e2e/.auth/state.json'
const HOME = '203.0.113.120'
const AWAY = '198.51.100.120'
const BLOCKED = '192.0.2.120'

/** 기준 주소와 같은 화면을 다른 모양으로 부르는 주소 — 첫 경로가 지원하는 언어가 아닌 것들 */
const SHAPES = (rest: string) => [`/x.y${rest}`, `/_next${rest}`, `/en${rest}`]

const db = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL! }) })

async function as(playwright: { request: { newContext: (o: object) => Promise<APIRequestContext> } }, ip: string, state: string | object = STATE) {
  return playwright.request.newContext({ baseURL: BASE, storageState: state, extraHTTPHeaders: { 'x-real-ip': ip, origin: BASE } })
}

/** 화면을 열지 않았다 — 200 이 아니고, 본문에 화면 틀(메뉴)도 화면의 자료도 없다 */
async function expectClosed(res: APIResponse, url: string) {
  expect(res.status(), url).not.toBe(200)
  const body = await res.text()
  expect(body, url).not.toContain('class="shell"')
  expect(body, url).not.toContain('@example.com')
}

const get = (api: APIRequestContext, url: string) => api.get(url, { maxRedirects: 0 })

test.describe.configure({ mode: 'serial' })
test.afterAll(async () => { await db.$disconnect() })

test('지원하지 않는 언어의 화면 주소는 404 이고 화면의 자료가 없다 — 로그인한 사람에게도', async ({ playwright }) => {
  const api = await as(playwright, HOME)
  expect((await get(api, '/ko/people')).status()).toBe(200)
  for (const url of SHAPES('/people')) {
    const res = await get(api, url)
    await expectClosed(res, url)
    expect(res.status(), url).toBe(404)
  }
  // 로그인 화면 · 정적 파일은 지금과 같다
  expect((await get(api, '/ko/login')).status()).not.toBe(404)
  expect((await get(api, '/favicon.ico')).status()).toBe(200)
  await api.dispose()
})

test('IP 자동 차단 — 차단된 IP 는 어떤 모양의 주소로도 화면을 열지 못한다', async ({ playwright }) => {
  const row = await db.block.create({ data: { ip: BLOCKED, reason: 'e2e 요청 입구 검사' } })
  const api = await as(playwright, BLOCKED)
  try {
    await expect.poll(async () => (await get(api, '/ko/people')).status(), { timeout: 15_000 }).toBe(403)
    for (const url of SHAPES('/people')) await expectClosed(await get(api, url), url)
  } finally {
    await db.block.update({ where: { id: row.id }, data: { releasedAt: new Date(), releasedBy: 'e2e' } })
    await api.dispose()
  }
})

test('허용 IP — 목록 밖의 최고 관리자는 어떤 모양의 주소로도 화면을 열지 못한다', async ({ playwright }) => {
  const allow = await db.ipAllowlist.create({ data: { cidr: `${HOME}/32`, note: 'e2e 요청 입구 검사', createdBy: 'e2e' } })
  await db.ipSetting.upsert({
    where: { id: 1 },
    create: { id: 1, enabled: true, confirmedAt: new Date() },
    update: { enabled: true, pendingUntil: null, confirmedAt: new Date(), version: { increment: 1 } },
  })
  const away = await as(playwright, AWAY)
  const home = await as(playwright, HOME)
  try {
    await expect.poll(async () => (await get(away, '/ko/people')).status(), { timeout: 15_000 }).toBe(403)
    for (const url of SHAPES('/people')) await expectClosed(await get(away, url), url)
    expect((await get(home, '/ko/people')).status()).toBe(200)
  } finally {
    await db.ipSetting.update({ where: { id: 1 }, data: { enabled: false, pendingUntil: null, version: { increment: 1 } } })
    await db.ipAllowlist.delete({ where: { id: allow.id } })
    // proxy 의 설정 캐시(5초)가 풀릴 때까지 — 헤더 없는 요청이 목록 밖으로 읽혀 다음 파일이 막히지 않게
    const plain = await playwright.request.newContext({ baseURL: BASE, storageState: STATE })
    await expect.poll(async () => (await get(plain, '/ko')).status(), { timeout: 15_000 }).not.toBe(403)
    await Promise.all([away.dispose(), home.dispose(), plain.dispose()])
  }
})

test('비밀번호 변경 강제 — 변경 전에는 어떤 모양의 주소로도 다른 화면을 열지 못한다', async ({ playwright }) => {
  await db.user.update({ where: { email: ADMIN.email }, data: { mustChangePassword: true } })
  const api = await as(playwright, HOME)
  try {
    expect((await get(api, '/ko/people')).headers()['location']).toContain('/ko/password')
    for (const url of SHAPES('/people')) await expectClosed(await get(api, url), url)
  } finally {
    await db.user.update({ where: { email: ADMIN.email }, data: { mustChangePassword: false } })
    await api.dispose()
  }
})

test('세션의 8시간 제한 — 로그인한 지 8시간이 지난 세션은 어떤 모양의 주소로도 화면을 열지 못한다', async ({ playwright }) => {
  // 공용 로그인 세션의 로그인 시각을 9시간 전으로 당긴다. 새로 로그인하면 한 사람 한 세션(13-348)이 공용 세션을 끊으므로 쓰지 않는다.
  // 기준 주소는 그 세션을 끊으므로 부르지 않는다 — 기준 주소의 판정은 tests/app/session.db.test.ts 가 본다
  const raw = JSON.parse(readFileSync(STATE, 'utf8')).cookies.find((c: { name: string }) => /session_token$/.test(c.name)).value as string
  const token = decodeURIComponent(raw).split('.')[0]!
  const { createdAt } = await db.session.findUniqueOrThrow({ where: { token } })
  await db.session.update({ where: { token }, data: { createdAt: new Date(Date.now() - 9 * 3_600_000) } })
  const api = await as(playwright, HOME)
  try {
    for (const url of SHAPES('/people')) await expectClosed(await get(api, url), url)
  } finally {
    await db.session.updateMany({ where: { token }, data: { createdAt } })
    await api.dispose()
  }
  // 세션은 그대로 남아 있다 — 다른 모양의 주소가 세션을 읽지 않고 404 로 끝났다
  expect(await db.session.count({ where: { token } })).toBe(1)
})

test('꺼진 기능 — 끈 기능의 화면은 어떤 모양의 주소로도 열리지 않는다', async ({ playwright }) => {
  const api = await as(playwright, HOME)
  const set = async (on: boolean) => {
    const r = await api.put('/api/settings/features', { data: { id: 'eol', on, reason: '테스트 — 요청 입구 검사' } })
    expect(r.status(), await r.text()).toBe(200)
  }
  await set(false)
  try {
    await expect.poll(async () => (await get(api, '/ko/eol')).status(), { timeout: 15_000 }).toBe(404)
    for (const url of SHAPES('/eol')) await expectClosed(await get(api, url), url)
  } finally {
    await set(true)
    await api.dispose()
  }
})
