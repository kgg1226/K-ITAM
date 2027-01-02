// 세션 정책(07-permissions "세션 정책", 05-questions U6-4 (가), 단계 U-6a) — 실제 Better Auth 와 proxy 를 가짜 시계로 돌린다.
// 유휴 30분은 lib/auth.ts 의 session 설정이, 로그인 뒤 8시간은 proxy.ts 의 createdAt 판정이 맡는다. DB 를 쓰는 테스트다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { hashPassword } from '@/lib/password'
import { SESSION_IDLE_SEC, SESSION_MAX_MS, SESSION_TOUCH_SEC } from '@/core/domain/auth/session'

// user 는 cleanDb 가 지우지 않으므로(시드 계정을 남긴다) 끝에서 직접 지운다.
const tag = `sess-${Date.now().toString(36)}`
const USER = `${tag}-u`
const EMAIL = `${tag}-u@example.com`
const PASSWORD = 'session-password-123456'
const MIN = 60_000

/** 시계를 옮긴다. Better Auth · proxy 의 시각 판정이 모두 이 시계를 쓴다. */
let now = 0
const at = (ms: number) => {
  now = ms
  vi.setSystemTime(new Date(ms))
}

async function makeUser() {
  await prisma.user.upsert({
    where: { id: USER },
    create: { id: USER, name: '세션 테스트', email: EMAIL, role: 'USER' },
    update: { role: 'USER', mustChangePassword: false },
  })
  await prisma.account.upsert({
    where: { id: `${USER}-cred` },
    create: { id: `${USER}-cred`, accountId: USER, providerId: 'credential', userId: USER, password: await hashPassword(PASSWORD) },
    update: { password: await hashPassword(PASSWORD) },
  })
}

/** 로그인해 세션 쿠키를 받는다 — 브라우저처럼 `Cookie` 헤더로 다시 보낸다. */
async function signIn(): Promise<{ cookie: string; token: string }> {
  const { auth } = await import('@/lib/auth')
  const r = await auth.api.signInEmail({ body: { email: EMAIL, password: PASSWORD }, returnHeaders: true })
  const cookie = r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  expect(cookie).toMatch(/session_token=/)
  return { cookie, token: r.response.token! }
}

const row = (token: string) => prisma.session.findUnique({ where: { token } })

async function getSession(cookie: string) {
  const { auth } = await import('@/lib/auth')
  return auth.api.getSession({ headers: new Headers({ cookie }), returnHeaders: true })
}

async function viaProxy(path: string, cookie: string) {
  const { proxy } = await import('@/proxy')
  return proxy(new NextRequest(`http://localhost:3000${path}`, { headers: { cookie } }))
}

beforeEach(async () => {
  await clean()
  await makeUser()
  vi.useFakeTimers({ toFake: ['Date'] })
  // 실제 시각 근처에서 시작한다 — 테스트마다 10초 넘게 떨어뜨려 로그인 속도 제한(10초 1회)에 걸리지 않게
  at(Date.UTC(2026, 10, 24, 0, 0, 0) + Math.floor(Math.random() * 1000) * 60 * MIN)
})
afterEach(() => {
  vi.useRealTimers()
})
afterAll(async () => {
  await clean()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

describe('유휴 30분 — Better Auth session(expiresIn 30분 · updateAge 5분)', () => {
  it('5분 안에 다시 요청하면 만료가 밀리지 않고(DB 쓰기 없음), 5분이 지나 요청하면 밀린다 — createdAt 은 그대로다', async () => {
    const t0 = now
    const { cookie, token } = await signIn()
    const first = (await row(token))!
    expect(first.expiresAt.getTime()).toBe(t0 + SESSION_IDLE_SEC * 1000)

    at(t0 + 4 * MIN)
    expect((await getSession(cookie)).response).not.toBeNull()
    const quiet = (await row(token))!
    expect(quiet.expiresAt.getTime()).toBe(first.expiresAt.getTime())
    expect(quiet.updatedAt.getTime()).toBe(first.updatedAt.getTime())

    at(t0 + SESSION_TOUCH_SEC * 1000 + MIN)
    const touched = await getSession(cookie)
    expect(touched.response).not.toBeNull()
    const moved = (await row(token))!
    expect(moved.expiresAt.getTime()).toBe(now + SESSION_IDLE_SEC * 1000)
    // Better Auth 1.7 은 밀 때 createdAt 을 바꾸지 않는다 — 8시간 판정이 이 값에 기댄다
    expect(moved.createdAt.getTime()).toBe(first.createdAt.getTime())
    // 쿠키도 다시 쓴다 — proxy 가 이 Set-Cookie 를 응답에 싣는다
    expect(touched.headers.getSetCookie().some((c) => c.includes('session_token='))).toBe(true)
  })

  it('30분 넘게 아무것도 하지 않으면 화면은 로그인으로, api 는 401 이고 그 세션 줄이 지워진다', async () => {
    const t0 = now
    const { cookie, token } = await signIn()
    at(t0 + SESSION_IDLE_SEC * 1000 + MIN)
    const page = await viaProxy('/ko/assets', cookie)
    expect(page.status).toBe(307)
    expect(page.headers.get('location')).toMatch(/\/ko\/login\?next=%2Fko%2Fassets$/) // R-356 — 원래 화면으로 복귀할 주소
    expect(await row(token)).toBeNull()

    const again = await signIn()
    at(now + SESSION_IDLE_SEC * 1000 + MIN)
    const api = await viaProxy('/api/lifecycle/assets', again.cookie)
    expect(api.status).toBe(401)
    expect(await api.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' })
    expect(await row(again.token)).toBeNull()
  })

  it('쓰는 동안 proxy 가 밀린 쿠키를 응답에 실어 브라우저 쿠키도 함께 밀린다', async () => {
    const t0 = now
    const { cookie } = await signIn()
    at(t0 + SESSION_TOUCH_SEC * 1000 + MIN)
    const res = await viaProxy('/ko/assets', cookie)
    expect(res.status).toBe(200)
    expect(res.headers.getSetCookie().some((c) => c.includes('session_token=') && /Max-Age=1800/i.test(c))).toBe(true)
  })
})

describe('로그인 뒤 8시간 — proxy 의 createdAt 판정', () => {
  it('쓰는 동안에도 8시간이 넘으면 화면은 로그인으로, api 는 401 이고 그 세션 줄이 지워진다', async () => {
    const t0 = now
    const { cookie, token } = await signIn()
    // 20분마다 화면을 연다 — 유휴로는 끊기지 않는다
    for (let t = t0 + 20 * MIN; t < t0 + SESSION_MAX_MS; t += 20 * MIN) {
      at(t)
      expect((await viaProxy('/ko/assets', cookie)).status, `${(t - t0) / MIN}분`).toBe(200)
    }
    expect(await row(token)).not.toBeNull()

    at(t0 + SESSION_MAX_MS)
    const api = await viaProxy('/api/lifecycle/assets', cookie)
    expect(api.status).toBe(401)
    expect(await api.json()).toMatchObject({ code: 'SIGN_IN_REQUIRED' })
    expect(await row(token)).toBeNull()
    // 끊은 세션의 쿠키는 지우라고 답한다
    expect(api.headers.getSetCookie().some((c) => c.includes('session_token=;') || /session_token=[^;]*;.*Max-Age=0/i.test(c))).toBe(true)
  })

  it('화면 요청이면 로그인 화면으로 보낸다 — 배포 전에 만든 7일짜리 세션도 같다', async () => {
    const { cookie, token } = await signIn()
    // 지금 쓰는 7일짜리 세션 — 만료는 멀었지만 로그인한 지 오래되었다
    await prisma.session.update({ where: { token }, data: { createdAt: new Date(now - 3 * 24 * 60 * MIN), expiresAt: new Date(now + 4 * 24 * 60 * MIN) } })
    const page = await viaProxy('/ko/assets', cookie)
    expect(page.status).toBe(307)
    expect(page.headers.get('location')).toMatch(/\/ko\/login\?next=%2Fko%2Fassets$/) // R-356 — 원래 화면으로 복귀할 주소
    expect(await row(token)).toBeNull()
  })

  it('8시간 직전에는 그대로 들어온다', async () => {
    const t0 = now
    const { cookie, token } = await signIn()
    await prisma.session.update({ where: { token }, data: { expiresAt: new Date(t0 + SESSION_MAX_MS + 10 * MIN) } })
    at(t0 + SESSION_MAX_MS - MIN)
    expect((await viaProxy('/ko/assets', cookie)).status).toBe(200)
    expect(await row(token)).not.toBeNull()
  })
})
