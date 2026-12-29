// 검증 환경의 시연 계정(03-decisions 13-76, 05-operations "검증 환경 — 예외 시연 계정", 리뷰 R-51). DB 를 쓰는 테스트다.
// 실제 Better Auth 로그인(`auth.api.signInEmail`)과 실제 시드(`prisma/seed.ts`, 자식 프로세스)를 돌린다.
// **값은 모두 가짜다** — 시연 계정의 이메일 · 비밀번호를 코드 · 테스트에 적지 않는다(R-51 완료 조건).
import { execFileSync } from 'node:child_process'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { PASSWORD_MIN_DEFAULT } from '@/core/domain/access/password'
import { prisma } from '@/core/infra/db'
import { hashPassword, verifyPassword } from '@/lib/password'
import { Prisma } from '@prisma/client'
import { createContract } from '@/modules/cost/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const tag = `demo-${Date.now().toString(36)}`
const DEMO_EMAIL = `${tag}-demo@example.com`
const OTHER_EMAIL = `${tag}-other@example.com`
const SHORT = 'abcd'
const OTHER_ID = `${tag}-other`

/** 시연 모드를 켠다 — Vercel 에서처럼 VERCEL=1 */
function demoOnEnv() {
  vi.stubEnv('DEMO_MODE', '1')
  vi.stubEnv('VERCEL', '1')
  vi.stubEnv('DEMO_ADMIN_EMAIL', DEMO_EMAIL)
  vi.stubEnv('DEMO_ADMIN_PASSWORD', SHORT)
}

async function signIn(email: string, password: string): Promise<{ ok: true; cookie: string } | { ok: false; status: unknown; code: unknown }> {
  const { auth } = await import('@/lib/auth')
  try {
    const r = await auth.api.signInEmail({ body: { email, password }, returnHeaders: true })
    return { ok: true, cookie: r.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ') }
  } catch (e) {
    const err = e as { status?: unknown; body?: { code?: unknown } }
    return { ok: false, status: err.status, code: err.body?.code }
  }
}

/** 시드를 자식 프로세스로 돌린다 — 배포 때와 같은 명령(`node --import tsx prisma/seed.ts`). 기본 계정 비밀번호도 가짜다. */
function runSeed(extra: Record<string, string>): { code: number; out: string } {
  const env: NodeJS.ProcessEnv = {
    NODE_ENV: 'test',
    PATH: process.env.PATH ?? '',
    DATABASE_URL: process.env.DATABASE_URL ?? '',
    BETTER_AUTH_SECRET: process.env.BETTER_AUTH_SECRET ?? 'test-placeholder-000000000000000000',
    BETTER_AUTH_URL: 'http://localhost:3000',
    SEED_ADMIN_EMAIL: `${tag}-seed@example.com`,
    SEED_ADMIN_PASSWORD: 'fake-seed-password-123',
    ...extra,
  }
  try {
    const out = execFileSync(process.execPath, ['--import', 'tsx', 'prisma/seed.ts'], { env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] })
    return { code: 0, out }
  } catch (e) {
    const err = e as { status?: number; stdout?: string; stderr?: string }
    return { code: err.status ?? 1, out: `${err.stdout ?? ''}${err.stderr ?? ''}` }
  }
}

const demoUser = () => prisma.user.findFirst({ where: { email: { equals: DEMO_EMAIL, mode: 'insensitive' } } })

async function cleanup() {
  const ids = (await prisma.user.findMany({ where: { email: { startsWith: tag } }, select: { id: true } })).map((u) => u.id)
  await prisma.changeLog.deleteMany({ where: { entityId: { in: ids } } })
  await prisma.block.deleteMany({ where: { userId: { in: ids } } })
  await prisma.loginLock.deleteMany({ where: { userId: { in: ids } } })
  await prisma.loginLog.deleteMany({ where: { OR: [{ userId: { in: ids } }, { attemptedId: { startsWith: tag } }] } })
  await prisma.session.deleteMany({ where: { userId: { in: ids } } })
  await prisma.account.deleteMany({ where: { userId: { in: ids } } })
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
}

beforeAll(async () => {
  await cleanup()
  // 다른 계정 — 짧은 비밀번호의 해시를 직접 심는다(만드는 길은 모두 12자로 막혀 있어 테스트에서만 만들 수 있다)
  await prisma.user.create({ data: { id: OTHER_ID, name: '다른 계정', email: OTHER_EMAIL, role: 'USER' } })
  await prisma.account.create({ data: { id: `${OTHER_ID}-c`, accountId: OTHER_ID, providerId: 'credential', userId: OTHER_ID, password: await hashPassword(SHORT) } })
})
afterEach(() => { vi.unstubAllEnvs() })
afterAll(async () => { await cleanup(); await prisma.$disconnect() })

describe('④ 시연 모드는 Vercel 에서만 — 밖에서 켜면 시드 · 서버 시작이 멈춘다', () => {
  it('VERCEL 이 없는 곳의 시드는 아무것도 만들지 않고 이유를 말하며 멈춘다', () => {
    const r = runSeed({ DEMO_MODE: '1', DEMO_ADMIN_EMAIL: DEMO_EMAIL, DEMO_ADMIN_PASSWORD: SHORT })
    expect(r.code).not.toBe(0)
    expect(r.out).toContain('검증 환경(Vercel, VERCEL=1)에서만')
    // 멈추는 문구에 시연 계정 값이 없다
    expect(r.out).not.toContain(DEMO_EMAIL)
  })

  it('서버 시작(instrumentation register)이 스케줄러보다 먼저 이유를 로그에 남기고 프로세스를 끝낸다', async () => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs')
    vi.stubEnv('DEMO_MODE', '1')
    vi.stubEnv('VERCEL', '')
    // 테스트 프로세스가 끝나지 않게 exit 을 가로챈다 — 불렸는지와 코드만 본다
    const exit = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => { throw new Error(`exit ${code}`) }) as never)
    const err = vi.spyOn(console, 'error').mockImplementation(() => {})
    try {
      const { register } = await import('@/instrumentation')
      await expect(register()).rejects.toThrow('exit 1')
      expect(String(err.mock.calls[0]?.[0])).toMatch(/검증 환경\(Vercel, VERCEL=1\)에서만/)
    } finally {
      exit.mockRestore()
      err.mockRestore()
    }
  })
})

describe('⑤ 시드를 두 번 돌려도 시연 계정은 하나 — 비밀번호 · 막음 · 차단을 되돌린다', () => {
  it('처음에 만들고(최고 관리자 · 바꾸라는 표시 없음), 둘째에 바꿔 둔 비밀번호 · 막음 · 차단을 되돌린다 — 이력은 시드 기록', async () => {
    const env = { DEMO_MODE: '1', VERCEL: '1', DEMO_ADMIN_EMAIL: DEMO_EMAIL, DEMO_ADMIN_PASSWORD: SHORT }
    const first = runSeed(env)
    expect(first.code).toBe(0)
    expect(first.out).toContain('시연 계정을 만들었습니다.')
    expect(first.out).not.toContain(DEMO_EMAIL)
    const u = (await demoUser())!
    expect(u).toMatchObject({ name: '시연 계정', role: 'SUPERADMIN', mustChangePassword: false, personId: null })

    // 시연 상대가 비밀번호를 바꾸고, 계정이 막히고(기본 계정 막음), 그 계정으로 IP 가 차단된 상태
    const acc = await prisma.account.findFirstOrThrow({ where: { userId: u.id, providerId: 'credential' } })
    await prisma.account.update({ where: { id: acc.id }, data: { password: await hashPassword('changed-by-someone-123') } })
    await prisma.user.update({ where: { id: u.id }, data: { mustChangePassword: true, role: 'USER' } })
    await prisma.loginLock.create({ data: { userId: u.id, reason: 'DEFAULT_ACCOUNT' } })
    const block = await prisma.block.create({ data: { ip: '198.51.100.7', userId: u.id, reason: 'BURST' } })

    const second = runSeed(env)
    expect(second.code).toBe(0)
    expect(second.out).toContain('막음 풀기 1건 · 차단 풀기 1건')
    expect(await prisma.user.count({ where: { email: { equals: DEMO_EMAIL, mode: 'insensitive' } } })).toBe(1)
    const after = (await demoUser())!
    expect(after).toMatchObject({ id: u.id, role: 'SUPERADMIN', mustChangePassword: false })
    const hash = (await prisma.account.findFirstOrThrow({ where: { userId: u.id, providerId: 'credential' } })).password!
    expect(await verifyPassword({ hash, password: SHORT })).toBe(true)
    expect(await prisma.loginLock.count({ where: { userId: u.id } })).toBe(0)
    expect((await prisma.block.findUniqueOrThrow({ where: { id: block.id } })).releasedAt).not.toBeNull()

    const logs = await prisma.changeLog.findMany({ where: { OR: [{ entityId: u.id }, { entityId: block.id }] }, orderBy: { at: 'asc' } })
    // 첫 시드의 USER_CREATE 가 먼저. 둘째 시드의 셋은 한 트랜잭션이라 `at` 이 같아 순서가 정해지지 않는다 — type 으로 정렬해 비교(리뷰 147)
    const rows = logs.map((l) => [l.type, l.source, l.actorId])
    expect(rows[0]).toEqual(['USER_CREATE', 'seed', null])
    expect(rows.slice(1).sort((a, b) => String(a[0]).localeCompare(String(b[0])))).toEqual([
      ['BLOCK_RELEASE', 'seed', null], ['LOGIN_UNLOCK', 'seed', null], ['PASSWORD_RESET', 'seed', null],
    ])
    // 이력에 이메일 · 비밀번호가 없다. 대상 글에 계정 id 조각도 없다(03-decisions 13-159 ④)
    expect(JSON.stringify(logs)).not.toContain(DEMO_EMAIL)
    expect(logs.map((l) => l.label).join(' ')).not.toContain(u.id.slice(0, 8))
    expect(JSON.stringify(logs.map((l) => [l.label, l.before, l.after]))).not.toContain(SHORT)
    await prisma.changeLog.deleteMany({ where: { entityId: block.id } })
  })

  it('두 값 중 하나가 없으면 시연 계정 단계만 건너뛰고 시드는 성공한다', () => {
    const r = runSeed({ DEMO_MODE: '1', VERCEL: '1', DEMO_ADMIN_EMAIL: `${tag}-none@example.com` })
    expect(r.code).toBe(0)
    expect(r.out).toContain('시연 계정 단계를 건너뜁니다')
  })
})

// 검증 환경은 배포마다 시드를 돌린다 — 예전에 정한 짧은 값이 이미 만든 계정의 배포까지 막지 않는지 본다(07-pitfalls 49)
describe('기본 계정 비밀번호 값(SEED_ADMIN_PASSWORD) — 계정을 새로 만들 때만 검사한다', () => {
  const BASE_EMAIL = `${tag}-base@example.com`
  const TOO_SHORT = 'x'.repeat(PASSWORD_MIN_DEFAULT - 1)
  const seedBase = (password?: string) => runSeed({ SEED_ADMIN_EMAIL: BASE_EMAIL, ...(password === undefined ? {} : { SEED_ADMIN_PASSWORD: password }) })
  const base = () => prisma.user.findUnique({ where: { email: BASE_EMAIL }, include: { accounts: { select: { password: true } } } })

  it('계정이 없고 값도 없으면 만들지 않고 멈춘다', async () => {
    const r = seedBase('')
    expect(r.code).not.toBe(0)
    expect(r.out).toContain('SEED_ADMIN_PASSWORD 가 없습니다')
    expect(await base()).toBeNull()
  })

  it('계정이 없고 값이 최소 길이보다 짧으면 만들지 않고 멈춘다 — 값은 출력하지 않는다', async () => {
    const r = seedBase(TOO_SHORT)
    expect(r.code).not.toBe(0)
    expect(r.out).toContain(`${PASSWORD_MIN_DEFAULT}자보다 짧습니다`)
    expect(r.out).not.toContain(TOO_SHORT)
    expect(await base()).toBeNull()
  })

  it('계정이 이미 있으면 값이 짧거나 없어도 시드는 성공하고 계정 · 비밀번호는 그대로다', async () => {
    expect(seedBase().code).toBe(0)
    const before = await base()
    expect(before).toMatchObject({ role: 'SUPERADMIN', mustChangePassword: true })
    expect(before!.accounts).toHaveLength(1)
    for (const password of [TOO_SHORT, '']) {
      const r = seedBase(password)
      expect(r.code).toBe(0)
      expect(r.out).toContain('기본 계정이 이미 있습니다')
    }
    expect(await base()).toEqual(before)
  }, 30_000) // 시드를 세 번 돌린다
})

describe('로그인 길이 — 12자 미만은 막고, 시연 모드의 시연 계정 하나만 건너뛴다', () => {
  it('① 시연 모드가 꺼져 있으면 짧은 비밀번호는 맞아도 401(틀린 비밀번호와 같은 답) · 실패 한 줄', async () => {
    const before = await prisma.loginLog.count({ where: { attemptedId: OTHER_EMAIL } })
    const r = await signIn(OTHER_EMAIL, SHORT)
    expect(r).toEqual({ ok: false, status: 'UNAUTHORIZED', code: 'INVALID_EMAIL_OR_PASSWORD' })
    expect(await prisma.session.count({ where: { userId: OTHER_ID } })).toBe(0)
    const logs = await prisma.loginLog.findMany({ where: { attemptedId: OTHER_EMAIL }, orderBy: { at: 'desc' } })
    expect(logs).toHaveLength(before + 1)
    expect(logs[0]).toMatchObject({ result: 'FAIL', failReason: 'INVALID_EMAIL_OR_PASSWORD' })
  })

  it('② 시연 모드 + 시연 이메일(대소문자 달라도)은 짧은 비밀번호로 들어간다', async () => {
    demoOnEnv()
    const r = await signIn(DEMO_EMAIL.toUpperCase(), SHORT)
    expect(r.ok).toBe(true)
  })

  it('③ 시연 모드여도 다른 이메일의 짧은 비밀번호는 401', async () => {
    demoOnEnv()
    expect(await signIn(OTHER_EMAIL, SHORT)).toEqual({ ok: false, status: 'UNAUTHORIZED', code: 'INVALID_EMAIL_OR_PASSWORD' })
  })

  it('시연 모드가 꺼지면 시연 계정도 짧은 비밀번호로 들어가지 못한다 — 예외는 시연 모드에만 있다', async () => {
    expect(await signIn(DEMO_EMAIL, SHORT)).toEqual({ ok: false, status: 'UNAUTHORIZED', code: 'INVALID_EMAIL_OR_PASSWORD' })
  })

  it('비밀번호 변경은 시연 모드 · 시연 계정이어도 12자 그대로', async () => {
    demoOnEnv()
    const r = await signIn(DEMO_EMAIL, SHORT)
    if (!r.ok) throw new Error('시연 계정으로 들어가지 못했다')
    const { auth } = await import('@/lib/auth')
    await expect(auth.api.changePassword({
      headers: new Headers({ cookie: r.cookie }),
      body: { currentPassword: SHORT, newPassword: 'efgh', revokeOtherSessions: false },
    })).rejects.toMatchObject({ body: { code: 'PASSWORD_TOO_SHORT' } })
  })
})

describe('13-79 — 검증 환경의 배포 시드가 R-34 이전 규칙의 월 환산을 다시 만든다(VERCEL 에서만)', () => {
  /** 검증 환경에 남아 있던 모양 — 계약 개월 수 12 인데 행 13개(2026-12 ~ 2027-12) × ₩836,000(÷ 13) */
  async function staleContract() {
    const sw = await prisma.software.create({ data: { name: `${tag} 예전 월 환산`, type: 'SAAS' } })
    const { id } = await createContract(asCtx('u-admin', OLD_ADMIN), {
      name: `${tag} 12월 시작`, vendor: null, cycle: 'ANNUAL', amount: '10868000', currency: 'KRW', renewDate: null, autoRenew: false,
      startDate: '2026-12-01', endDate: '2027-12-01', months: 12, softwareIds: [sw.id],
    })
    await prisma.costAccrual.deleteMany({ where: { contractId: id } })
    const old = Array.from({ length: 13 }, (_, i) => `${2026 + Math.floor((11 + i) / 12)}-${String(((11 + i) % 12) + 1).padStart(2, '0')}`)
    await prisma.costAccrual.createMany({ data: old.map((period) => ({ contractId: id, period, amountKrw: new Prisma.Decimal('836000') })) })
    return { id, softwareId: sw.id }
  }
  async function drop(c: { id: string; softwareId: string }) {
    await prisma.changeLog.deleteMany({ where: { entityId: c.id } })
    await prisma.costAccrual.deleteMany({ where: { contractId: c.id } })
    await prisma.contractTarget.deleteMany({ where: { contractId: c.id } })
    await prisma.contract.delete({ where: { id: c.id } })
    await prisma.software.delete({ where: { id: c.softwareId } })
  }
  const rows = (id: string) => prisma.costAccrual.findMany({ where: { contractId: id }, orderBy: { period: 'asc' } })

  it('VERCEL 이 아니면 건드리지 않는다 — 운영은 명령으로 한 번 돌린다', async () => {
    const c = await staleContract()
    try {
      expect(runSeed({}).code).toBe(0)
      expect(await rows(c.id)).toHaveLength(13)
    } finally { await drop(c) }
  })

  it('VERCEL=1 이면 시작 달부터 12달 · ÷ 12(나머지는 마지막 달)로 다시 만들고, 두 번째 배포에는 걸리지 않는다', async () => {
    const c = await staleContract()
    try {
      const first = runSeed({ VERCEL: '1' })
      expect(first.code).toBe(0)
      expect(first.out).toMatch(/어긋난 계약 \d+건 가운데 \d+건을 다시 만들었습니다/)
      const after = await rows(c.id)
      expect(after.map((r) => r.period)).toEqual(Array.from({ length: 12 }, (_, i) => `${2026 + Math.floor((11 + i) / 12)}-${String(((11 + i) % 12) + 1).padStart(2, '0')}`))
      expect(after.slice(0, 11).every((r) => r.amountKrw.toFixed(0) === '905666')).toBe(true)
      expect(after.reduce((s, r) => s + BigInt(r.amountKrw.toFixed(0)), 0n)).toBe(10_868_000n)
      // 사람이 누른 것이 아니라 source=system 이력 하나
      expect(await prisma.changeLog.count({ where: { entityId: c.id, source: 'system' } })).toBe(1)
      const second = runSeed({ VERCEL: '1' })
      expect(second.code).toBe(0)
      expect(await prisma.changeLog.count({ where: { entityId: c.id, source: 'system' } })).toBe(1)
    } finally { await drop(c) }
  })
})
