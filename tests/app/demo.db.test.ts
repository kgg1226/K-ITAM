// 검증 환경의 시연 계정(03-decisions 13-76, 05-operations "검증 환경 — 예외 시연 계정", 리뷰 R-51). DB 를 쓰는 테스트다.
// 실제 Better Auth 로그인(`auth.api.signInEmail`)과 실제 시드(`prisma/seed.ts`, 자식 프로세스)를 돌린다.
// **값은 모두 가짜다** — 시연 계정의 이메일 · 비밀번호를 코드 · 시험에 적지 않는다(R-51 완료 조건).
import { execFileSync } from 'node:child_process'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { hashPassword, verifyPassword } from '@/lib/password'

const tag = `demo-${Date.now().toString(36)}`
const DEMO_EMAIL = `${tag}-demo@example.test`
const OTHER_EMAIL = `${tag}-other@example.test`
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
    SEED_ADMIN_EMAIL: `${tag}-seed@example.test`,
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
  // 다른 계정 — 짧은 비밀번호의 해시를 직접 심는다(만드는 길은 모두 12자로 막혀 있어 시험에서만 만들 수 있다)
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
    // 시험 프로세스가 끝나지 않게 exit 을 가로챈다 — 불렸는지와 코드만 본다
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
    expect(logs.map((l) => [l.type, l.source, l.actorId])).toEqual([
      ['USER_CREATE', 'seed', null], ['PASSWORD_RESET', 'seed', null], ['LOGIN_UNLOCK', 'seed', null], ['BLOCK_RELEASE', 'seed', null],
    ])
    // 이력에 이메일 · 비밀번호가 없다
    expect(JSON.stringify(logs)).not.toContain(DEMO_EMAIL)
    expect(JSON.stringify(logs.map((l) => [l.label, l.before, l.after]))).not.toContain(SHORT)
    await prisma.changeLog.deleteMany({ where: { entityId: block.id } })
  })

  it('두 값 중 하나가 없으면 시연 계정 단계만 건너뛰고 시드는 성공한다', () => {
    const r = runSeed({ DEMO_MODE: '1', VERCEL: '1', DEMO_ADMIN_EMAIL: `${tag}-none@example.test` })
    expect(r.code).toBe(0)
    expect(r.out).toContain('시연 계정 단계를 건너뜁니다')
  })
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
