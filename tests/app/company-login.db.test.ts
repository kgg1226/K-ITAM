// 회사 계정으로 로그인(03-flows 32, 03-decisions 13-282 — 리뷰 R-236). 가짜 OIDC 공급자(127.0.0.1)를 띄워 실제 로그인 왕복을
// Better Auth 처리기로 돌린다 — 재직 생성 · 퇴사 거절 · 휴직 거절 · 명단 밖 거절 · 기존 계정 연결 · 미리 배정한 권한 그룹 · 비밀번호 로그인 막음.
// 사람 · 이메일은 example.com 지어낸 값만.
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { startMockOidc, type MockOidc, type MockProfile } from '@/e2e/fixtures/mock-oidc'
import { hashPassword } from '@/lib/password'
import { asSuper } from '@/tests/ctx'

const tag = `oidc-${Date.now().toString(36)}`
const mail = (n: string) => `${tag}-${n}@example.com`
const BASE = (process.env.BETTER_AUTH_URL ?? 'http://localhost:3000').replace(/\/$/, '')
/** 로그인마다 다른 IP — 회사 계정 시작의 속도 제한(10초 3회, 03-flows 1)에 걸리지 않게 */
let ipSeq = 0
const nextIp = () => `203.0.113.${100 + (ipSeq++ % 100)}`

let mock: MockOidc
let handler: (req: Request) => Promise<Response>
let grantAccount: typeof import('@/core/app/access/admin').grantAccount
let reissuePassword: typeof import('@/core/app/access/admin').reissuePassword
let findCompanyLoginState: typeof import('@/core/app/access/company').findCompanyLoginState
let directory: typeof import('@/modules/directory/service')
/** 파기로 이메일이 가려진 계정 · 사람 — afterAll 이 이메일로 찾지 못하므로 따로 기억한다 */
const disposedUsers: string[] = []
const disposedPeople: string[] = []

/** 쿠키 병 — 응답의 Set-Cookie 를 모아 다음 요청에 싣는다 */
function jar() {
  const m = new Map<string, string>()
  return {
    take(res: Response) {
      for (const c of res.headers.getSetCookie()) {
        const [pair] = c.split(';')
        const i = pair!.indexOf('=')
        const k = pair!.slice(0, i)
        const v = pair!.slice(i + 1)
        if (v === '' || /max-age=0/i.test(c)) m.delete(k)
        else m.set(k, v)
      }
    },
    header: () => [...m].map(([k, v]) => `${k}=${v}`).join('; '),
    has: (part: string) => [...m.keys()].some((k) => k.includes(part)),
  }
}

/** 회사 계정 로그인 한 번 — 공급자에서 되돌아온 뒤 앱이 보낸 곳(Location)과 쿠키 병 */
async function companySignIn(p: MockProfile) {
  mock.setNextUser(p)
  const c = jar()
  const IP = nextIp()
  const headers = { 'content-type': 'application/json', origin: BASE, 'x-real-ip': IP, 'user-agent': 'vitest' }
  const start = await handler(new Request(`${BASE}/api/auth/sign-in/social`, {
    method: 'POST', headers,
    body: JSON.stringify({ provider: 'company', callbackURL: '/ko', errorCallbackURL: '/ko/login', disableRedirect: true }),
  }))
  expect(start.status, await start.clone().text()).toBe(200)
  c.take(start)
  const { url } = (await start.json()) as { url: string }
  const auth = await fetch(url, { redirect: 'manual' })
  const back = auth.headers.get('location')!
  expect(back.startsWith(`${BASE}/api/auth/callback/company`)).toBe(true)
  const done = await handler(new Request(back, { headers: { cookie: c.header(), 'x-real-ip': IP, 'user-agent': 'vitest' } }))
  c.take(done)
  return { status: done.status, location: done.headers.get('location') ?? '', jar: c }
}

async function person(n: string, status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT' = 'ACTIVE') {
  return prisma.person.create({
    data: {
      email: mail(n), name: `회사 ${n}`, status,
      ...(status === 'LEFT' ? { retainUntil: new Date('2030-01-01') } : {}),
    },
  })
}

const userOf = (email: string) => prisma.user.findFirst({ where: { email }, include: { accounts: true } })
const lastLog = (email: string) => prisma.loginLog.findFirst({ where: { attemptedId: email }, orderBy: { at: 'desc' } })

beforeAll(async () => {
  mock = await startMockOidc(0, 'k-itam-test')
  process.env.OIDC_ISSUER = mock.issuer
  process.env.OIDC_CLIENT_ID = 'k-itam-test'
  process.env.OIDC_CLIENT_SECRET = 'test-secret-not-real'
  process.env.OIDC_PROVIDER_NAME = '예시 회사 계정'
  // lib/auth 는 불러올 때 .env 를 읽으므로 값을 넣은 뒤에 불러온다
  handler = (await import('@/lib/auth')).auth.handler
  ;({ grantAccount, reissuePassword } = await import('@/core/app/access/admin'))
  ;({ findCompanyLoginState } = await import('@/core/app/access/company'))
  directory = await import('@/modules/directory/service')
  await prisma.user.create({ data: { id: `${tag}-op`, name: '운영자', email: mail('op'), role: 'SUPERADMIN' } })
})

afterAll(async () => {
  const users = await prisma.user.findMany({ where: { email: { startsWith: tag } }, select: { id: true } })
  const ids = [...users.map((u) => u.id), ...disposedUsers]
  await prisma.loginLog.deleteMany({ where: { OR: [{ userId: { in: ids } }, { attemptedId: { startsWith: tag } }] } })
  await prisma.deviceCookie.deleteMany({ where: { userId: { in: ids } } })
  await prisma.userPermGroup.deleteMany({ where: { userId: { in: ids } } })
  await prisma.permGroup.deleteMany({ where: { name: { startsWith: tag } } })
  await prisma.changeLog.deleteMany({ where: { entityId: { in: ids } } })
  await prisma.user.deleteMany({ where: { id: { in: ids } } })
  await prisma.personDisposal.deleteMany({ where: { personId: { in: disposedPeople } } })
  await prisma.changeLog.deleteMany({ where: { entityId: { in: disposedPeople } } })
  await prisma.person.deleteMany({ where: { OR: [{ email: { startsWith: tag } }, { id: { in: disposedPeople } }] } })
  await mock?.close()
})

describe('회사 계정 로그인 — 명단 판정(13-282 ②)', () => {
  it('재직이면 첫 로그인 때 일반 사용자 계정이 생기고 그 임직원과 이어진다', async () => {
    const p = await person('active')
    const r = await companySignIn({ sub: `${tag}-a`, email: p.email.toUpperCase(), name: '회사 재직' })
    expect(r.status).toBe(302)
    expect(r.location).toBe('/ko')
    expect(r.jar.has('session_token')).toBe(true)
    const u = await userOf(p.email)
    expect(u?.role).toBe('USER')
    expect(u?.personId).toBe(p.id)
    expect(u?.accounts.map((a) => a.providerId)).toEqual(['company'])
    // 공급자 토큰은 남기지 않는다
    expect(u?.accounts[0]?.idToken ?? null).toBeNull()
    expect(u?.accounts[0]?.accessToken ?? null).toBeNull()
    const ok = await prisma.loginLog.findFirst({ where: { userId: u!.id }, orderBy: { at: 'desc' } })
    expect(ok?.result).toBe('SUCCESS')
  })

  it.each([
    ['left', 'LEFT', 'COMPANY_LEFT'],
    ['leave', 'ON_LEAVE', 'COMPANY_ON_LEAVE'],
  ] as const)('%s — 계정을 만들지 않고 거절하며 사유는 로그인 이력에만', async (n, status, reason) => {
    const p = await person(n, status)
    const r = await companySignIn({ sub: `${tag}-${n}`, email: p.email, name: `회사 ${n}` })
    expect(r.location.startsWith('/ko/login?error=company_account_denied')).toBe(true)
    expect(r.location).not.toContain(reason)
    expect(await userOf(p.email)).toBeNull()
    const log = await lastLog(p.email)
    expect(log?.result).toBe('BLOCKED')
    expect(log?.failReason).toBe(reason)
  })

  it('명단 밖 — 거절 · COMPANY_NOT_LISTED', async () => {
    const email = mail('outsider')
    const r = await companySignIn({ sub: `${tag}-o`, email, name: '명단 밖' })
    expect(r.location.startsWith('/ko/login?error=company_account_denied')).toBe(true)
    expect(await userOf(email)).toBeNull()
    expect((await lastLog(email))?.failReason).toBe('COMPANY_NOT_LISTED')
  })

  it('이미 생긴 계정도 퇴사 처리 뒤 다시 로그인하면 거절한다', async () => {
    const p = await person('later')
    expect((await companySignIn({ sub: `${tag}-l`, email: p.email, name: '회사 later' })).location).toBe('/ko')
    await prisma.person.update({ where: { id: p.id }, data: { status: 'LEFT', retainUntil: new Date('2030-01-01') } })
    const r = await companySignIn({ sub: `${tag}-l`, email: p.email, name: '회사 later' })
    expect(r.location.startsWith('/ko/login?error=')).toBe(true)
    expect((await lastLog(p.email))?.failReason).toBe('COMPANY_LEFT')
  })
})

describe('회사 계정 로그인 — 이메일 확인 · 최고 관리자 계정(리뷰 296)', () => {
  it.each([
    ['false', false],
    ['클레임 없음', null],
  ] as const)('email_verified %s — 재직이어도 새 계정을 만들지 않는다', async (n, emailVerified) => {
    const p = await person(`unv-new-${n === 'false' ? 'f' : 'n'}`)
    const r = await companySignIn({ sub: `${tag}-unv-${n === 'false' ? 'f' : 'n'}`, email: p.email, name: '미확인', emailVerified })
    expect(r.location.startsWith('/ko/login?error=company_account_denied')).toBe(true)
    expect(await userOf(p.email)).toBeNull()
    expect((await lastLog(p.email))?.failReason).toBe('COMPANY_EMAIL_UNVERIFIED')
  })

  it('email_verified 가 거짓이면 같은 이메일의 기존 계정에 잇지 않는다', async () => {
    const p = await person('unv-link')
    const id = `${tag}-unv-link`
    await prisma.user.create({ data: { id, name: '기존', email: p.email, role: 'USER', personId: p.id } })
    const r = await companySignIn({ sub: `${tag}-unv-l`, email: p.email, name: '기존', emailVerified: false })
    expect(r.location.startsWith('/ko/login?error=company_account_denied')).toBe(true)
    expect(r.jar.has('session_token')).toBe(false)
    expect(await prisma.account.count({ where: { userId: id } })).toBe(0)
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0)
    expect((await lastLog(p.email))?.failReason).toBe('COMPANY_EMAIL_UNVERIFIED')
  })

  it('같은 이메일이 최고 관리자 계정이면 재직이어도 잇지 않는다 — 비상용 계정은 비밀번호로만', async () => {
    const p = await person('super')
    const id = `${tag}-super`
    await prisma.user.create({ data: { id, name: '최고 관리자', email: p.email, role: 'SUPERADMIN', personId: p.id } })
    const r = await companySignIn({ sub: `${tag}-sup`, email: p.email.toUpperCase(), name: '최고 관리자' })
    expect(r.location.startsWith('/ko/login?error=company_account_denied')).toBe(true)
    expect(await prisma.account.count({ where: { userId: id } })).toBe(0)
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0)
    expect((await lastLog(p.email))?.failReason).toBe('COMPANY_SUPERADMIN')
  })
})

describe('회사 계정 로그인 — 기존 계정 · 권한 부여(13-282 ③)', () => {
  it('같은 이메일의 로컬 계정에 잇는다 — 새 계정을 만들지 않고 임시 비밀번호 표시를 지운다', async () => {
    const p = await person('local')
    const id = `${tag}-local`
    await prisma.user.create({ data: { id, name: '로컬', email: p.email, role: 'USER', mustChangePassword: true, personId: p.id } })
    await prisma.account.create({
      data: { id: `${id}-cred`, accountId: id, providerId: 'credential', userId: id, password: await hashPassword('old-password-123') },
    })
    const r = await companySignIn({ sub: `${tag}-loc`, email: p.email, name: '로컬' })
    expect(r.location).toBe('/ko')
    const users = await prisma.user.findMany({ where: { email: p.email }, include: { accounts: true } })
    expect(users).toHaveLength(1)
    expect(users[0]!.accounts.map((a) => a.providerId).sort()).toEqual(['company', 'credential'])
    expect(users[0]!.mustChangePassword).toBe(false)
  })

  it('권한 부여는 비밀번호 없이 계정만 만들고, 미리 배정한 권한 그룹이 첫 로그인 뒤에도 그대로 붙는다', async () => {
    const p = await person('granted')
    const made = await grantAccount(asSuper(`${tag}-op`), { personId: p.id })
    expect(made.companyLogin).toBe(true)
    expect(made.tempPassword).toBeNull()
    const before = await userOf(p.email)
    expect(before?.accounts).toEqual([])
    expect(before?.mustChangePassword).toBe(false)
    const g = await prisma.permGroup.create({ data: { name: `${tag}-g` } })
    await prisma.userPermGroup.create({ data: { userId: made.userId, groupId: g.id } })

    expect((await companySignIn({ sub: `${tag}-g`, email: p.email, name: '부여' })).location).toBe('/ko')
    const after = await userOf(p.email)
    expect(after?.id).toBe(made.userId)
    expect(await prisma.userPermGroup.count({ where: { userId: made.userId, groupId: g.id } })).toBe(1)
    // 회사 계정 설치처는 일반 사용자에게 임시 비밀번호를 다시 발급하지 않는다
    await expect(reissuePassword(asSuper(`${tag}-op`), { userId: made.userId })).rejects.toThrow(/회사 계정/)
  })

  it('일반 사용자의 비밀번호 로그인은 비밀번호가 맞아도 거절한다(비상용 최고 관리자만)', async () => {
    const p = await person('pw')
    const id = `${tag}-pw`
    await prisma.user.create({ data: { id, name: '비밀번호', email: p.email, role: 'USER', personId: p.id } })
    await prisma.account.create({
      data: { id: `${id}-cred`, accountId: id, providerId: 'credential', userId: id, password: await hashPassword('right-password-123') },
    })
    const res = await handler(new Request(`${BASE}/api/auth/sign-in/email`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', origin: BASE, 'x-real-ip': '203.0.113.237', 'user-agent': 'vitest' },
      body: JSON.stringify({ email: p.email, password: 'right-password-123' }),
    }))
    expect(res.status).toBe(403)
    const log = await prisma.loginLog.findFirst({ where: { userId: id }, orderBy: { at: 'desc' } })
    expect(log?.failReason).toBe('COMPANY_LOGIN_REQUIRED')
    expect(await prisma.session.count({ where: { userId: id } })).toBe(0)
  })

  it('접속 보안 상태 줄 — 켜짐 · 공급자 이름 · 마지막 로그인', async () => {
    const s = await findCompanyLoginState()
    expect(s?.provider).toBe('예시 회사 계정')
    expect(s?.ready).toBe(true)
    expect(s?.lastLoginAt).not.toBeNull()
  })
})

describe('첫 로그인의 이름 · 사진과 파기 뒤 다시 입사(13-438 · 리뷰 R-397)', () => {
  it('첫 로그인 계정의 이름은 명단의 이름이고, 공급자의 이름 · 사진 주소는 저장하지 않는다', async () => {
    const p = await person('named')
    const r = await companySignIn({ sub: `${tag}-named`, email: p.email, name: 'Provider Name', picture: 'https://pics.example.com/a.jpg' })
    expect(r.location).toBe('/ko')
    const u = await userOf(p.email)
    expect([u?.name, u?.image ?? null]).toEqual([p.name, null])
    // 다시 로그인해도 공급자의 값으로 덮지 않는다
    await companySignIn({ sub: `${tag}-named`, email: p.email, name: 'Provider Again', picture: 'https://pics.example.com/b.jpg' })
    const again = await userOf(p.email)
    expect([again?.name, again?.image ?? null]).toEqual([p.name, null])
  })

  it('파기한 사람이 다시 입사해 같은 이메일로 등록되면 회사 계정으로 로그인할 수 있다', async () => {
    const op = asSuper(`${tag}-op`)
    const p = await person('again')
    expect((await companySignIn({ sub: `${tag}-again`, email: p.email, name: 'Again' })).location).toBe('/ko')
    const first = await userOf(p.email)
    disposedUsers.push(first!.id)
    disposedPeople.push(p.id)
    const v = async () => (await prisma.person.findUniqueOrThrow({ where: { id: p.id } })).version
    await directory.changePersonStatus(op, { id: p.id, version: await v(), status: 'LEFT' })
    await prisma.person.update({ where: { id: p.id }, data: { retainUntil: new Date('2020-01-01') } })
    await directory.disposePerson(op, { id: p.id, version: await v() })
    // 파기한 계정에 사진 주소 · 공급자의 고유 번호가 남지 않는다
    const gone = await prisma.user.findUniqueOrThrow({ where: { id: first!.id }, include: { accounts: true } })
    expect([gone.name, gone.image, gone.accounts.length]).toEqual(['파기됨', null, 0])

    const back = await person('again')
    const r = await companySignIn({ sub: `${tag}-again`, email: back.email, name: 'Again' })
    expect(r.location).toBe('/ko')
    const u = await userOf(back.email)
    expect(u?.id).not.toBe(first!.id)
    expect(u?.personId).toBe(back.id)
    expect(u?.accounts.map((a) => a.providerId)).toEqual(['company'])
  })
})
