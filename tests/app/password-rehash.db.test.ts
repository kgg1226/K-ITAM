// 로그인 성공 뒤 해시 다시 저장(03-decisions 13-271, 리뷰 R-221) — 실제 Better Auth 로그인으로 확인한다. DB 를 쓰는 테스트다.
// 예전 형식(솔트:키) 해시를 가진 계정이 로그인하면 저장값이 새 형식(scrypt$N$r$p$…)으로 바뀌고, 그 값으로 다시 로그인된다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scryptSync } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { verifyPassword } from '@/lib/password'

const tag = `rehash-${Date.now().toString(36)}`
const USER = `${tag}-u`
const EMAIL = `${tag}-u@example.com`
const PASSWORD = 'rehash-password-123456'
const MIN = 60_000

/** R-221 전 형식 — N=16384 · r=8 · p=1, `솔트hex:키hex` */
function legacyHash(pw: string): string {
  const salt = Buffer.alloc(16, 11)
  return `${salt.toString('hex')}:${scryptSync(pw, salt, 64, { N: 16384, r: 8, p: 1 }).toString('hex')}`
}

const stored = async () =>
  (await prisma.account.findUniqueOrThrow({ where: { id: `${USER}-cred` }, select: { password: true } })).password!

async function signIn(password: string) {
  const { auth } = await import('@/lib/auth')
  return auth.api.signInEmail({ body: { email: EMAIL, password } })
}

let now = 0
const at = (ms: number) => {
  now = ms
  vi.setSystemTime(new Date(ms))
}

beforeEach(async () => {
  await clean()
  await prisma.user.upsert({
    where: { id: USER },
    create: { id: USER, name: '해시 테스트', email: EMAIL, role: 'USER' },
    update: { role: 'USER', mustChangePassword: false },
  })
  await prisma.account.upsert({
    where: { id: `${USER}-cred` },
    create: { id: `${USER}-cred`, accountId: USER, providerId: 'credential', userId: USER, password: legacyHash(PASSWORD) },
    update: { password: legacyHash(PASSWORD) },
  })
  vi.useFakeTimers({ toFake: ['Date'] })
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

describe('로그인 뒤 해시 다시 저장', () => {
  it('예전 형식 해시로 로그인하면 새 형식으로 저장되고, 다음 로그인은 저장값을 바꾸지 않는다', async () => {
    const before = await stored()
    expect(before).toContain(':')
    await signIn(PASSWORD)
    const after = await stored()
    expect(after).not.toBe(before)
    expect(after.startsWith('scrypt$16384$8$1$')).toBe(true)
    expect(await verifyPassword({ hash: after, password: PASSWORD })).toBe(true)

    at(now + 20_000) // 로그인 속도 제한(10초 1회)을 피한다
    await signIn(PASSWORD)
    expect(await stored()).toBe(after)
  })

  it('비밀번호가 틀리면 저장값을 바꾸지 않는다', async () => {
    const before = await stored()
    await expect(signIn(PASSWORD + 'x')).rejects.toThrow()
    expect(await stored()).toBe(before)
  })
})
