// 비밀번호 최소 길이 설정(03-decisions 13-338, 리뷰 R-285) — 권한 · 범위 · 사유 · 변경 이력, 그리고 실제 Better Auth 비밀번호 변경 · 로그인이
// 설정값을 따르는지 본다. DB 를 쓰는 테스트다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { isAPIError } from 'better-auth/api'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { hashPassword, verifyPassword } from '@/lib/password'
import { Invalid, NotFound } from '@/core/domain/errors'
import { COMMON_PASSWORD_CODE, SHORT_PASSWORD_CODE } from '@/core/domain/access/password'
import { passwordMinLength, updatePasswordMinLength } from '@/core/app/settings/password-length'

const tag = `pwlen-${Date.now().toString(36)}`
const USER = `${tag}-u`
const EMAIL = `${tag}-u@example.com`
/** 설정 전에 정한 기존 비밀번호 — 12자 */
const OLD12 = 'kettle-2026x'
const MIN = 60_000

const editor = asCtx(`${tag}-ed`, { access_security: 2 })
const viewer = asCtx(`${tag}-vw`, { access_security: 1 })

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

const setLength = (length: number) => prisma.appSetting.upsert({
  where: { id: 1 }, create: { passwordMinLength: length }, update: { passwordMinLength: length },
})

beforeEach(async () => {
  await clean()
  for (const [id, name] of [[editor.userId, '길이 테스트 수정'], [viewer.userId, '길이 테스트 조회']] as const) {
    await prisma.user.upsert({ where: { id }, create: { id, name, email: `${id}@example.com`, role: 'USER' }, update: {} })
  }
  await prisma.user.upsert({
    where: { id: USER },
    create: { id: USER, name: '길이 테스트 사용자', email: EMAIL, role: 'USER' },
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

describe('비밀번호 최소 길이 설정 — 권한 · 범위 · 사유 · 변경 이력 (R-285)', () => {
  it('설정 행이 없으면 기본값 15', async () => {
    expect(await passwordMinLength()).toBe(15)
  })

  it('접속 보안 수정 권한이 없으면 404 — 조회 권한 · 일반 사용자 모두 저장되지 않는다', async () => {
    await expect(updatePasswordMinLength(viewer, { length: 12, reason: '정책 변경' })).rejects.toBeInstanceOf(NotFound)
    await expect(updatePasswordMinLength(asUser(`${tag}-us`), { length: 12, reason: '정책 변경' })).rejects.toBeInstanceOf(NotFound)
    expect(await passwordMinLength()).toBe(15)
    expect(await prisma.changeLog.count({ where: { entityId: 'passwordMinLength' } })).toBe(0)
  })

  it('범위 7 · 65 · 정수 아님은 400, 8 · 64 는 저장된다', async () => {
    for (const bad of [7, 65, 12.5]) {
      await expect(updatePasswordMinLength(editor, { length: bad, reason: '정책 변경' }), String(bad)).rejects.toBeInstanceOf(Invalid)
    }
    expect(await updatePasswordMinLength(editor, { length: 8, reason: '정책 변경' })).toEqual({ changed: 1 })
    expect(await passwordMinLength()).toBe(8)
    expect(await updatePasswordMinLength(editor, { length: 64, reason: '정책 변경' })).toEqual({ changed: 1 })
    expect(await passwordMinLength()).toBe(64)
  })

  it('변경 사유가 없으면 400 · 같은 값이면 기록하지 않는다', async () => {
    await expect(updatePasswordMinLength(editor, { length: 12, reason: '   ' })).rejects.toBeInstanceOf(Invalid)
    expect(await updatePasswordMinLength(editor, { length: 15, reason: '그대로' })).toEqual({ changed: 0 })
    expect(await prisma.changeLog.count({ where: { entityId: 'passwordMinLength' } })).toBe(0)
  })

  it('저장하면 변경 이력에 이전 → 이후 값과 사유 · 수행자가 남는다', async () => {
    await updatePasswordMinLength(editor, { length: 12, reason: '  사내 보안 정책 개정  ' })
    const row = await prisma.changeLog.findFirstOrThrow({ where: { entityId: 'passwordMinLength' } })
    expect(row).toMatchObject({
      entity: 'app_setting', type: 'SETTING_UPDATE', label: '비밀번호 최소 길이', action: 'UPDATE', actorId: editor.userId,
      before: { passwordMinLength: 15 }, after: { passwordMinLength: 12, reason: '사내 보안 정책 개정' },
    })
  })

  it('최고 관리자도 저장할 수 있다', async () => {
    await prisma.user.upsert({ where: { id: `${tag}-su` }, create: { id: `${tag}-su`, name: '길이 테스트 최고', email: `${tag}-su@example.com`, role: 'SUPERADMIN' }, update: {} })
    expect(await updatePasswordMinLength(asSuper(`${tag}-su`), { length: 20, reason: '정책 변경' })).toEqual({ changed: 1 })
  })
})

describe('비밀번호 변경 · 로그인이 설정값을 따른다 (13-338 ② ④)', () => {
  it('설정을 8 로 낮추면 8자 비밀번호로 바꿀 수 있고, 그 비밀번호로 로그인된다', async () => {
    await setLength(8)
    const cookie = await signIn(OLD12)
    tick()
    expect(await codeOf(change(cookie, 'zq7-kx2w'))).toBeNull()
    expect(await verifyPassword({ hash: await stored(), password: 'zq7-kx2w' })).toBe(true)
    tick()
    expect(await signIn('zq7-kx2w')).toMatch(/session_token=/)
  })

  it('설정 8 에서도 8 ~ 14자 흔한 비밀번호는 거절한다(13-338 ⑤)', async () => {
    await setLength(8)
    const cookie = await signIn(OLD12)
    const before = await stored()
    for (const common of ['password', 'Qwertyuiop']) {
      tick()
      expect(await codeOf(change(cookie, common)), common).toBe(COMMON_PASSWORD_CODE)
    }
    expect(await stored()).toBe(before)
  })

  it('설정을 20 으로 올려도 기존 12자 비밀번호는 로그인되고, 새 비밀번호 19자는 거절 · 20자는 받는다', async () => {
    await setLength(20)
    const cookie = await signIn(OLD12)
    const before = await stored()
    tick()
    expect(await codeOf(change(cookie, 'blue-kettle-river-26'.slice(0, 19)))).toBe(SHORT_PASSWORD_CODE)
    expect(await stored()).toBe(before)
    tick()
    expect(await codeOf(change(cookie, 'blue-kettle-river-26'))).toBeNull()
  })

  it('거절 문구의 숫자가 그때의 설정값이다', async () => {
    await setLength(18)
    const cookie = await signIn(OLD12)
    tick()
    try {
      await change(cookie, 'blue-kettle-261')
      expect.unreachable()
    } catch (e) {
      expect((e as { body?: { message?: string } }).body?.message).toBe('비밀번호는 18자 이상이어야 합니다.')
    }
  })
})
