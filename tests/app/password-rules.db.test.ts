// 비밀번호 규칙(03-decisions 13-305 · 13-306, 리뷰 R-259) — 실제 Better Auth 로그인 · 비밀번호 변경으로 확인한다. DB 를 쓰는 테스트다.
// ① 15자 전에 정한 12자 비밀번호는 그대로 로그인된다 ② 새 비밀번호는 설정값(기본 15자) 이상 ③ 내장 목록의 흔한 · 유출된 비밀번호는 저장할 때 거절한다.
// 설정값을 바꾼 경우는 tests/app/password-length.db.test.ts(13-338, 리뷰 R-285). 로그인 하한은 8자(13-338 ④).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isAPIError } from 'better-auth/api'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { hashPassword, verifyPassword } from '@/lib/password'
import { COMMON_PASSWORD_CODE } from '@/core/domain/access/password'

const tag = `pwrule-${Date.now().toString(36)}`
const USER = `${tag}-u`
const EMAIL = `${tag}-u@example.com`
/** 15자 전에 정한 비밀번호 — 12자 */
const OLD12 = 'kettle-2026x'
const MIN = 60_000

const stored = async () =>
  (await prisma.account.findUniqueOrThrow({ where: { id: `${USER}-cred` }, select: { password: true } })).password!

async function signIn(password: string): Promise<string> {
  const { auth } = await import('@/lib/auth')
  const r = await auth.api.signInEmail({ body: { email: EMAIL, password }, returnHeaders: true })
  return r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
}

async function change(cookie: string, newPassword: string) {
  const { auth } = await import('@/lib/auth')
  return auth.api.changePassword({
    body: { currentPassword: OLD12, newPassword, revokeOtherSessions: false },
    headers: new Headers({ cookie }),
  })
}

/** 오류 코드를 꺼낸다 — 성공하면 null */
async function codeOf(p: Promise<unknown>): Promise<string | null> {
  try {
    await p
    return null
  } catch (e) {
    expect(isAPIError(e), String(e)).toBe(true)
    return ((e as { body?: { code?: string } }).body?.code) ?? 'UNKNOWN'
  }
}

let now = 0
/** 속도 제한(로그인 10초 1회 · 변경 10초 3회)을 피하려고 시계를 앞으로 민다 */
const tick = () => {
  now += 20_000
  vi.setSystemTime(new Date(now))
}

beforeEach(async () => {
  await clean()
  await prisma.user.upsert({
    where: { id: USER },
    create: { id: USER, name: '비밀번호 규칙 테스트', email: EMAIL, role: 'USER' },
    update: { role: 'USER', mustChangePassword: false },
  })
  const hash = await hashPassword(OLD12)
  await prisma.account.upsert({
    where: { id: `${USER}-cred` },
    create: { id: `${USER}-cred`, accountId: USER, providerId: 'credential', userId: USER, password: hash },
    update: { password: hash },
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  now = Date.UTC(2026, 11, 22, 0, 0, 0) + Math.floor(Math.random() * 1000) * 60 * MIN
  vi.setSystemTime(new Date(now))
})
afterEach(() => {
  vi.useRealTimers()
})
afterAll(async () => {
  await clean()
  await prisma.user.deleteMany({ where: { id: { startsWith: tag } } })
  await prisma.$disconnect()
})

describe('비밀번호 규칙 — 로그인 8자 · 새로 정할 때 기본 15자 · 흔한 비밀번호 거절', () => {
  it('15자 전에 정한 12자 비밀번호로 로그인된다(13-306 ①)', async () => {
    const cookie = await signIn(OLD12)
    expect(cookie).toMatch(/session_token=/)
  })

  it('7자는 로그인에서 맞춰 보지도 않고 틀린 비밀번호와 같은 답을 준다(하한 8자, 13-338 ④)', async () => {
    expect(await codeOf(signIn('kettle7'))).toBe('INVALID_EMAIL_OR_PASSWORD')
  })

  it('기본 설정에서 새 비밀번호 14자는 거절하고 15자는 받는다 — 저장값이 바뀐다', async () => {
    const cookie = await signIn(OLD12)
    const before = await stored()
    tick()
    expect(await codeOf(change(cookie, 'blue-kettle-26'))).toBe('PASSWORD_TOO_SHORT')
    expect(await stored()).toBe(before)
    tick()
    expect(await codeOf(change(cookie, 'blue-kettle-261'))).toBeNull()
    expect(await verifyPassword({ hash: await stored(), password: 'blue-kettle-261' })).toBe(true)
  })

  it('내장 목록의 비밀번호는 대소문자와 상관없이 저장할 때 거절하고, 저장값은 그대로다(13-305)', async () => {
    const cookie = await signIn(OLD12)
    const before = await stored()
    for (const common of ['1q2w3e4r5t6y7u8i9o0p', '1Q2W3E4R5T6Y7U8I9O0P']) {
      tick()
      expect(await codeOf(change(cookie, common)), common).toBe(COMMON_PASSWORD_CODE)
    }
    expect(await stored()).toBe(before)
  })

  it('현재 비밀번호가 틀려도 흔한 비밀번호 거절이 먼저다 — 새 비밀번호에 대한 답만 준다', async () => {
    const cookie = await signIn(OLD12)
    tick()
    const { auth } = await import('@/lib/auth')
    const p = auth.api.changePassword({
      body: { currentPassword: 'wrong-current-password', newPassword: '1q2w3e4r5t6y7u8i9o0p' },
      headers: new Headers({ cookie }),
    })
    expect(await codeOf(p)).toBe(COMMON_PASSWORD_CODE)
  })
})
