// 동시 로그인 한 사람 한 세션 · 멀티 디바이스(03-flows 1 "동시 로그인 · 멀티 디바이스", 03-decisions 13-348 · 리뷰 R-292).
// 실제 Better Auth 로그인 · 서버 판정 함수로 본다 — 패스키 창 자체는 e2e(가상 인증기)가 본다. DB 를 쓰는 테스트다.
import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKeyPairSync, sign } from 'node:crypto'
import { isAPIError } from 'better-auth/api'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { asCtx, asSuper, asUser } from '@/tests/ctx'
import { hashPassword } from '@/lib/password'
import { Conflict, NotFound } from '@/core/domain/errors'
import { DEVICE_CHECK_REQUIRED, STEP_COOKIE } from '@/core/domain/access/multi-device'
import { deviceKeyIdOf, readStepToken, sha256Hex } from '@/core/app/access/device-key'
import {
  checkDeviceLogin, endAllForLockTx, endedOfToken, isUsableCode, issueDeviceCode, listDevicesOf, registerDevice, revokeDevice,
  updateMultiDevice,
} from '@/core/app/access/multi-device'

const tag = `md-${Date.now().toString(36)}`
const A = `${tag}-a`
const B = `${tag}-b`
const SUPER = `${tag}-s`
const EMAIL_A = `${tag}-a@example.com`
const PW = 'kettle-lantern-2026'
const MIN = 60_000

const sup = asSuper(SUPER)
const editor = asCtx(`${tag}-ed`, { access_security: 2 })

function pair() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const j = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const jwk = { kty: 'EC' as const, crv: 'P-256' as const, x: j.x, y: j.y }
  const signOf = (msg: string) => sign('sha256', Buffer.from(msg), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  return { jwk, id: deviceKeyIdOf(jwk), signOf }
}

let now = 0
const tick = () => { now += 20_000; vi.setSystemTime(new Date(now)) }

async function signIn(): Promise<{ cookie: string; setCookies: string[] }> {
  const { auth } = await import('@/lib/auth')
  tick()
  const r = await auth.api.signInEmail({ body: { email: EMAIL_A, password: PW }, returnHeaders: true })
  const setCookies = r.headers.getSetCookie()
  return { cookie: setCookies.map((c) => c.split(';')[0]).join('; '), setCookies }
}

async function errorOf(p: Promise<unknown>) {
  try {
    await p
    return null
  } catch (e) {
    expect(isAPIError(e), String(e)).toBe(true)
    return e as { body?: { code?: string }; headers?: Headers }
  }
}

const tokenOf = (cookie: string) => decodeURIComponent(/session_token=([^;]+)/.exec(cookie)![1]!).split('.')[0]!
const setMd = (on: boolean) => prisma.appSetting.upsert({ where: { id: 1 }, create: { multiDevice: on }, update: { multiDevice: on } })

/** 등록 기기 하나를 바로 만든다(코드 발급 → 등록). 패스키 줄도 함께 — 로그인 확인이 패스키 주인을 본다 */
async function enroll(userId: string, role: 'USER' | 'SUPERADMIN' = 'USER') {
  const k = pair()
  const { code } = await issueDeviceCode(sup, userId)
  const r = await registerDevice({ userId, role, code, jwk: k.jwk, signature: k.signOf('reg-challenge'), challenge: 'reg-challenge', label: 'Chrome · Windows' })
  expect(r.ok).toBe(true)
  const cred = `cred-${k.id.slice(0, 12)}`
  const pk = await prisma.passkey.create({
    data: { id: `pk-${k.id.slice(0, 16)}`, publicKey: 'x', userId, credentialID: cred, counter: 0, deviceType: 'singleDevice', backedUp: false, createdAt: new Date() },
  })
  await prisma.deviceKey.update({ where: { id: k.id }, data: { passkeyId: pk.id } })
  return { ...k, cred, passkeyId: pk.id }
}

beforeEach(async () => {
  await clean()
  for (const [id, name, role] of [[A, '기기 테스트 가', 'USER'], [B, '기기 테스트 나', 'USER'], [SUPER, '기기 테스트 관리', 'SUPERADMIN'], [editor.userId, '기기 테스트 수정', 'USER']] as const) {
    await prisma.user.upsert({ where: { id }, create: { id, name, email: id === A ? EMAIL_A : `${id}@example.com`, role }, update: { role, mustChangePassword: false } })
  }
  // cleanDb 는 세션을 남긴다(시드 계정) — 이 테스트의 계정 세션만 지운다
  await prisma.session.deleteMany({ where: { userId: { in: [A, B, SUPER, editor.userId] } } })
  const hash = await hashPassword(PW)
  await prisma.account.upsert({
    where: { id: `${A}-cred` },
    create: { id: `${A}-cred`, accountId: A, providerId: 'credential', userId: A, password: hash },
    update: { password: hash },
  })
  vi.useFakeTimers({ toFake: ['Date'] })
  now = Date.UTC(2026, 11, 23, 0, 0, 0) + Math.floor(Math.random() * 1000) * 60 * MIN
  vi.setSystemTime(new Date(now))
})

afterAll(async () => {
  vi.useRealTimers()
  await clean()
  await prisma.$disconnect()
})

describe('멀티 디바이스 꺼짐 — 한 사람 한 세션(13-348 ①)', () => {
  it('새로 로그인하면 그 사람의 앞 세션이 끝나고, 끝난 쿠키는 이유를 안다', async () => {
    const first = await signIn()
    const second = await signIn()
    const t1 = tokenOf(first.cookie)
    const t2 = tokenOf(second.cookie)
    const sessions = await prisma.session.findMany({ where: { userId: A }, select: { token: true } })
    expect(sessions.map((s) => s.token)).toEqual([t2])
    expect((await endedOfToken(t1))?.reason).toBe('SIGNED_IN_ELSEWHERE')
    expect(await endedOfToken(t2)).toBeNull()
    const ended = await prisma.loginLog.findMany({ where: { userId: A, result: 'ENDED' } })
    expect(ended).toHaveLength(1)
    expect(ended[0]!.sessionHash).toBe(sha256Hex(t1))
  })
})

describe('멀티 디바이스 켜짐 — 비밀번호 단계(13-348 ②)', () => {
  it('비밀번호가 맞아도 세션을 만들지 않고 기기 확인으로 보낸다 — 단계 쿠키만 심는다', async () => {
    await setMd(true)
    const { auth } = await import('@/lib/auth')
    tick()
    // HTTP 로 부른다 — 응답의 Set-Cookie 를 그대로 본다
    const base = process.env.BETTER_AUTH_URL!
    const res = await auth.handler(new Request(`${base}/api/auth/sign-in/email`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: base },
      body: JSON.stringify({ email: EMAIL_A, password: PW }),
    }))
    expect(res.status).toBe(403)
    expect(((await res.json()) as { code?: string }).code).toBe(DEVICE_CHECK_REQUIRED)
    expect(await prisma.session.count({ where: { userId: A } })).toBe(0)
    expect(await prisma.loginLog.count({ where: { userId: A, result: 'SUCCESS' } })).toBe(0)
    const cookies = res.headers.getSetCookie().join('\n')
    const step = new RegExp(`${STEP_COOKIE}=([^;]+)`).exec(cookies)?.[1]
    expect(step, '단계 쿠키가 응답에 없다').toBeTruthy()
    expect(readStepToken(decodeURIComponent(step!))?.userId).toBe(A)
    // 세션 쿠키는 지운다(값 없이 만료)
    expect(cookies).toMatch(/session_token=;/)
  })

  it('틀린 비밀번호는 단계로 가지 않는다(401)', async () => {
    await setMd(true)
    const { auth } = await import('@/lib/auth')
    tick()
    const e = await errorOf(auth.api.signInEmail({ body: { email: EMAIL_A, password: 'wrong-password-xx' } }))
    expect(e?.body?.code).not.toBe(DEVICE_CHECK_REQUIRED)
  })
})

describe('기기 확인(13-348 ③) — 하나라도 틀리면 거절', () => {
  it('등록 안 된 기기 · 다른 일회용 값 · 다른 계정의 패스키 · 다른 계정의 기기 · 해제된 기기', async () => {
    const a = await enroll(A)
    const b = await enroll(B)
    const ok = { stepUserId: A, credentialId: a.cred, keyId: a.id, signature: a.signOf('ch-1'), challenge: 'ch-1' }
    expect(await checkDeviceLogin(ok)).toBe(true)
    // 등록 안 된 기기 — 키가 없다
    const stray = pair()
    expect(await checkDeviceLogin({ ...ok, keyId: stray.id, signature: stray.signOf('ch-1') })).toBe(false)
    // 같은 서명을 다른 일회용 값에 다시 쓴다(되풀이)
    expect(await checkDeviceLogin({ ...ok, challenge: 'ch-2' })).toBe(false)
    // 위조 — 다른 키로 서명
    expect(await checkDeviceLogin({ ...ok, signature: stray.signOf('ch-1') })).toBe(false)
    // 다른 계정의 패스키 · 다른 계정의 기기
    expect(await checkDeviceLogin({ ...ok, credentialId: b.cred })).toBe(false)
    expect(await checkDeviceLogin({ ...ok, keyId: b.id, signature: b.signOf('ch-1') })).toBe(false)
    // 해제 — 해제한 뒤에는 같은 서명도 거절
    await revokeDevice(asUser(A), a.id, null)
    expect(await checkDeviceLogin(ok)).toBe(false)
  })
})

describe('기기 등록 코드(13-348 ④)', () => {
  it('최고 관리자만 발급 — 그 밖은 404', async () => {
    await expect(issueDeviceCode(asUser(B), A)).rejects.toBeInstanceOf(NotFound)
    await expect(issueDeviceCode(editor, A)).rejects.toBeInstanceOf(NotFound)
  })

  it('틀린 코드 · 지난 코드 · 다른 계정의 코드 · 쓴 코드는 받지 않는다. 새로 발급하면 앞 코드는 만료', async () => {
    const k = pair()
    const reg = (code: string, userId = A) => registerDevice({
      userId, role: 'USER', code, jwk: k.jwk, signature: k.signOf('c'), challenge: 'c', label: 'Safari · macOS',
    })
    const first = await issueDeviceCode(sup, A)
    const second = await issueDeviceCode(sup, A)
    expect(await isUsableCode(A, first.code)).toBe(false)
    expect(await isUsableCode(A, second.code)).toBe(true)
    expect((await reg('ZZZZZZZZ')).ok).toBe(false)
    // 다른 계정의 코드
    const forB = await issueDeviceCode(sup, B)
    expect(await isUsableCode(A, forB.code)).toBe(false)
    expect((await reg(forB.code)).ok).toBe(false)
    // 지난 코드(15분)
    now += 16 * MIN; vi.setSystemTime(new Date(now))
    expect((await reg(second.code)).ok).toBe(false)
    // 새 코드로는 된다 — 같은 코드를 다시 쓰면 안 된다
    const third = await issueDeviceCode(sup, A)
    expect((await reg(third.code)).ok).toBe(true)
    const k2 = pair()
    expect((await registerDevice({ userId: A, role: 'USER', code: third.code, jwk: k2.jwk, signature: k2.signOf('c'), challenge: 'c', label: 'x' })).ok).toBe(false)
    // 코드 원문은 어디에도 남지 않는다 — 해시만
    const logs = JSON.stringify(await prisma.changeLog.findMany({ where: { type: { in: ['DEVICE_CODE_ISSUE', 'DEVICE_REGISTER'] } } }))
    expect(logs).not.toContain(third.code)
    expect(await prisma.deviceCode.count({ where: { codeHash: sha256Hex(third.code) } })).toBe(1)
  })

  it('기기 서명이 등록 일회용 값에 맞지 않으면 코드를 쓰지 않는다', async () => {
    const k = pair()
    const { code } = await issueDeviceCode(sup, A)
    const r = await registerDevice({ userId: A, role: 'USER', code, jwk: k.jwk, signature: k.signOf('other'), challenge: 'c', label: 'x' })
    expect(r.ok).toBe(false)
    expect(await isUsableCode(A, code)).toBe(true)
  })

  it('코드 없는 이 기기 등록은 최고 관리자만', async () => {
    const k = pair()
    const args = { code: null, jwk: k.jwk, signature: k.signOf('c'), challenge: 'c', label: 'x' }
    expect((await registerDevice({ ...args, userId: A, role: 'USER' })).ok).toBe(false)
    expect((await registerDevice({ ...args, userId: SUPER, role: 'SUPERADMIN' })).ok).toBe(true)
  })
})

describe('등록 기기 보기 · 해제(13-348 ⑤)', () => {
  it('본인 · 최고 관리자만 — 남의 기기는 404. 해제하면 그 기기의 세션이 끝나고 쓰는 곳 없는 패스키도 지운다', async () => {
    const a = await enroll(A)
    await expect(listDevicesOf(asUser(B), A)).rejects.toBeInstanceOf(NotFound)
    await expect(revokeDevice(asUser(B), a.id, null)).rejects.toBeInstanceOf(NotFound)
    expect((await listDevicesOf(asUser(A), A)).map((d) => d.id)).toEqual([a.id])
    expect((await listDevicesOf(sup, A)).map((d) => d.id)).toEqual([a.id])
    // 그 기기로 만든 세션 하나(성공 줄의 deviceKeyId 로 잇는다)
    await prisma.session.create({ data: { id: `${tag}-s1`, token: `${tag}-tok1`, userId: A, expiresAt: new Date(now + 30 * MIN), createdAt: new Date(now), updatedAt: new Date(now) } })
    await prisma.loginLog.create({ data: { ip: '198.51.100.7', userId: A, sessionHash: sha256Hex(`${tag}-tok1`), result: 'SUCCESS', deviceKeyId: a.id } })
    const { sessionsEnded } = await revokeDevice(sup, a.id, '198.51.100.8')
    expect(sessionsEnded).toBe(1)
    expect((await endedOfToken(`${tag}-tok1`))?.reason).toBe('DEVICE_REVOKED')
    expect(await prisma.passkey.count({ where: { id: a.passkeyId } })).toBe(0)
    expect(await listDevicesOf(asUser(A), A)).toEqual([])
    await expect(revokeDevice(sup, a.id, null)).rejects.toBeInstanceOf(NotFound)
  })

  it('로그인을 막으면 등록 기기를 모두 해제한다(13-348 ⑥)', async () => {
    await enroll(A)
    await enroll(A)
    const r = await prisma.$transaction((tx) => endAllForLockTx(tx, sup, A))
    expect(r.devicesRevoked).toBe(2)
    expect(await prisma.deviceKey.count({ where: { userId: A, revokedAt: null } })).toBe(0)
  })
})

describe('켜고 끄기(13-348 ②)', () => {
  it('접속 보안 수정 권한만 — 켤 때는 켜는 사람의 해제되지 않은 기기가 이 브라우저에 있어야', async () => {
    await expect(updateMultiDevice(asUser(B), { on: true, reason: '테스트' })).rejects.toBeInstanceOf(NotFound)
    await expect(updateMultiDevice(editor, { on: true, reason: '테스트' })).rejects.toBeInstanceOf(Conflict)
    const mine = await enroll(editor.userId)
    const other = await enroll(B)
    await expect(updateMultiDevice(editor, { on: true, reason: '테스트', deviceKeyId: other.id })).rejects.toBeInstanceOf(Conflict)
    expect(await updateMultiDevice(editor, { on: true, reason: '테스트', deviceKeyId: mine.id })).toEqual({ changed: 1 })
    expect(await updateMultiDevice(editor, { on: true, reason: '테스트', deviceKeyId: mine.id })).toEqual({ changed: 0 })
    const log = await prisma.changeLog.findFirstOrThrow({ where: { type: 'SETTING_UPDATE', entityId: 'multiDevice' } })
    expect(log.after).toMatchObject({ multiDevice: true, reason: '테스트' })
    // 끌 때는 기기 없이도 된다
    expect(await updateMultiDevice(editor, { on: false, reason: '테스트 끝' })).toEqual({ changed: 1 })
  })
})
