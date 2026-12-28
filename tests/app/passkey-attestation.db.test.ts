// 패스키 등록 — 인증서가 포함된 등록 응답은 라이브러리 검증 전에 증명문을 지워 `none` 으로 바꾼다(03-decisions 13-386 · 리뷰 R-320).
// @simplewebauthn/server 13.3.3 은 신뢰 앵커가 있는 형식(apple 등)의 x5c 를 받으면 인증서에 적힌 폐기 목록(CRL) 주소로 요청한다
// (공개 권고 GHSA-2g3p-m8c9-hhwh). 그 주소를 로컬 HTTP 서버로 두고 수신이 0건인지 본다. 가드를 빼면 1건이 온다(PR 에 기재).
// 증명을 그대로 돌려주는 인증기도 등록되고, 그 패스키로 기기 확인 로그인이 된다.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { createHash, generateKeyPairSync, sign, type KeyObject } from 'node:crypto'
import { createServer, type Server } from 'node:http'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import { hashPassword } from '@/lib/password'
import { DEVICE_CHECK_REQUIRED, DEVICE_CODE_INVALID, DEVICE_KEY_HEADER, DEVICE_PUB_HEADER } from '@/core/domain/access/multi-device'
import { deviceKeyIdOf } from '@/core/app/access/device-key'

const tag = `pka-${Date.now().toString(36)}`
const SUPER = `${tag}-s`
const EMAIL = `${tag}-s@example.com`
const PW = 'harbor-quartz-2026'
/** 테스트 인증서(자체 서명, 비밀 없음) — 폐기 목록 주소 http://127.0.0.1:47391/r320.crl. 개인 키는 쓰지 않는다(요청은 서명 확인 전에 나간다) */
const CERT_DER = Buffer.from('MIIB+jCCAZ+gAwIBAgIUMOMd+/xQ6/wquD9dq3P45SILdW4wCgYIKoZIzj0EAwIwODEfMB0GA1UEAwwWUi0zMjAgdGVzdCBhdHRlc3RhdGlvbjEVMBMGA1UECgwMRXhhbXBsZSBUZXN0MB4XDTI2MTIyODIyMTQ1OFoXDTM2MTIyNTIyMTQ1OFowODEfMB0GA1UEAwwWUi0zMjAgdGVzdCBhdHRlc3RhdGlvbjEVMBMGA1UECgwMRXhhbXBsZSBUZXN0MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAECxfztjZFPcznqH0MwGoVJHopeKx0cY5jN0jCo5x/Kc3SmlTfVJyQiKlKwlEcDSH7QASRkOhLhF4DVWa/n+MrTqOBhjCBgzAdBgNVHQ4EFgQUfOIgZZ3N3n2eWRA7e1Ium60sNekwHwYDVR0jBBgwFoAUfOIgZZ3N3n2eWRA7e1Ium60sNekwDwYDVR0TAQH/BAUwAwEB/zAwBgNVHR8EKTAnMCWgI6Ahhh9odHRwOi8vMTI3LjAuMC4xOjQ3MzkxL3IzMjAuY3JsMAoGCCqGSM49BAMCA0kAMEYCIQDhP0U267GjjXhuf2poe/w0y2CFHGJ+JF1e/6MTtGh99AIhAM1EFzLO7vVrEcps+b5EQwceWf5XCpVJ06zvCrCHrigu', 'base64')
const CRL_PORT = 47391

let hits = 0
let server: Server

// ── CBOR 쓰기(테스트용 최소 구현) ──
function head(major: number, n: number): Buffer {
  if (n < 24) return Buffer.from([(major << 5) | n])
  if (n < 256) return Buffer.from([(major << 5) | 24, n])
  if (n < 65536) return Buffer.from([(major << 5) | 25, n >> 8, n & 255])
  const b = Buffer.alloc(5); b[0] = (major << 5) | 26; b.writeUInt32BE(n, 1); return b
}
type V = number | string | Buffer | V[] | Map<V, V>
function cbor(v: V): Buffer {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v)
  if (typeof v === 'string') { const t = Buffer.from(v, 'utf8'); return Buffer.concat([head(3, t.length), t]) }
  if (Buffer.isBuffer(v)) return Buffer.concat([head(2, v.length), v])
  if (Array.isArray(v)) return Buffer.concat([head(4, v.length), ...v.map(cbor)])
  return Buffer.concat([head(5, v.size), ...[...v].flatMap(([k, x]) => [cbor(k), cbor(x)])])
}

/** 등록 응답 하나 — 형식 · 증명문만 바꾼다. 나머지(challenge · origin · rpIdHash · 공개 키)는 라이브러리가 증명 단계까지 가도록 맞춘다 */
function registration(challenge: string, fmt: string, attStmt: Map<V, V>, credKey: { publicKey: KeyObject }) {
  const base = process.env.BETTER_AUTH_URL!
  const rpId = new URL(base).hostname
  const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.create', challenge, origin: new URL(base).origin, crossOrigin: false }))
  const j = credKey.publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const cose = cbor(new Map<V, V>([[1, 2], [3, -7], [-1, 1], [-2, Buffer.from(j.x, 'base64url')], [-3, Buffer.from(j.y, 'base64url')]]))
  const credId = Buffer.from(`${tag}-${fmt}-cred`)
  const len = Buffer.alloc(2); len.writeUInt16BE(credId.length)
  const authData = Buffer.concat([
    createHash('sha256').update(rpId).digest(), Buffer.from([0x45]), Buffer.alloc(4), Buffer.alloc(16), len, credId, cose,
  ])
  const attestationObject = cbor(new Map<V, V>([['fmt', fmt], ['attStmt', attStmt], ['authData', authData]]))
  return {
    id: credId.toString('base64url'), rawId: credId.toString('base64url'), type: 'public-key', clientExtensionResults: {},
    response: { clientDataJSON: clientDataJSON.toString('base64url'), attestationObject: attestationObject.toString('base64url'), transports: ['internal'] },
  }
}

let cached: string | null = null
/** 최고 관리자 세션 — 한 번만 로그인한다(로그인 횟수 제한) */
async function superCookie(): Promise<string> {
  if (cached) return cached
  const { auth } = await import('@/lib/auth')
  const base = process.env.BETTER_AUTH_URL!
  const res = await auth.handler(new Request(`${base}/api/auth/sign-in/email`, {
    method: 'POST', headers: { 'content-type': 'application/json', origin: base }, body: JSON.stringify({ email: EMAIL, password: PW }),
  }))
  expect(res.status, await res.clone().text()).toBe(200)
  cached = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ')
  return cached
}

/** 기기 등록 키(브라우저 WebCrypto 의 키와 같은 꼴) */
function devicePair() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const j = publicKey.export({ format: 'jwk' }) as { x: string; y: string }
  const jwk = { kty: 'EC' as const, crv: 'P-256' as const, x: j.x, y: j.y }
  const id = deviceKeyIdOf(jwk)
  const signOf = (msg: string) => sign('sha256', Buffer.from(msg), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  return { jwk, id, header: (challenge: string) => `${id}.${signOf(challenge)}` }
}

/** 등록 창 값 받기 → 등록 검증(최고 관리자의 이 기기 등록) — 응답 상태 · 오류 코드와 로그인에 쓸 키 */
async function register(fmt: string, attStmt: Map<V, V>) {
  const cred = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const dev = devicePair()
  const { auth } = await import('@/lib/auth')
  const base = process.env.BETTER_AUTH_URL!
  const cookie = await superCookie()
  const opt = await auth.handler(new Request(`${base}/api/auth/passkey/generate-register-options`, { headers: { cookie, origin: base } }))
  expect(opt.status, await opt.clone().text()).toBe(200)
  const { challenge } = (await opt.json()) as { challenge: string }
  const both = [cookie, ...opt.headers.getSetCookie().map((c) => c.split(';')[0])].join('; ')
  const res = await auth.handler(new Request(`${base}/api/auth/passkey/verify-registration`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json', origin: base, cookie: both,
      [DEVICE_PUB_HEADER]: Buffer.from(JSON.stringify(dev.jwk)).toString('base64url'), [DEVICE_KEY_HEADER]: dev.header(challenge),
    },
    body: JSON.stringify({ response: registration(challenge, fmt, attStmt, cred) }),
  }))
  const reg = registration(challenge, fmt, attStmt, cred)
  return { status: res.status, code: ((await res.json().catch(() => ({}))) as { code?: string }).code, cred, dev, credId: reg.id }
}

/** 비밀번호 → 기기 확인(패스키 서명 + 기기 등록 키 서명) — 세션이 생기는가 */
async function deviceLogin(credId: string, cred: { privateKey: KeyObject }, dev: ReturnType<typeof devicePair>) {
  const { auth } = await import('@/lib/auth')
  const base = process.env.BETTER_AUTH_URL!
  const json = { 'content-type': 'application/json', origin: base, 'x-real-ip': '198.51.100.71' }
  const pw = await auth.handler(new Request(`${base}/api/auth/sign-in/email`, { method: 'POST', headers: json, body: JSON.stringify({ email: EMAIL, password: PW }) }))
  expect(((await pw.json()) as { code?: string }).code).toBe(DEVICE_CHECK_REQUIRED)
  const step = pw.headers.getSetCookie().map((c) => c.split(';')[0]).filter((c) => !/=$/.test(c!)).join('; ')
  const opt = await auth.handler(new Request(`${base}/api/auth/passkey/generate-authenticate-options`, { headers: { ...json, cookie: step } }))
  expect(opt.status, await opt.clone().text()).toBe(200)
  const { challenge } = (await opt.json()) as { challenge: string }
  const cookie = [step, ...opt.headers.getSetCookie().map((c) => c.split(';')[0])].join('; ')
  const rpId = new URL(base).hostname
  const clientDataJSON = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge, origin: new URL(base).origin, crossOrigin: false }))
  const authenticatorData = Buffer.concat([createHash('sha256').update(rpId).digest(), Buffer.from([0x05]), Buffer.from([0, 0, 0, 1])])
  const signature = sign('sha256', Buffer.concat([authenticatorData, createHash('sha256').update(clientDataJSON).digest()]), cred.privateKey)
  const res = await auth.handler(new Request(`${base}/api/auth/passkey/verify-authentication`, {
    method: 'POST', headers: { ...json, cookie, [DEVICE_KEY_HEADER]: dev.header(challenge) },
    body: JSON.stringify({ response: {
      id: credId, rawId: credId, type: 'public-key', clientExtensionResults: {},
      response: { clientDataJSON: clientDataJSON.toString('base64url'), authenticatorData: authenticatorData.toString('base64url'), signature: signature.toString('base64url') },
    } }),
  }))
  return { status: res.status, body: await res.text(), session: /session_token=[^;]+/.test(res.headers.getSetCookie().join('\n')) }
}

beforeAll(async () => {
  server = createServer((_req, res) => { hits++; res.writeHead(404).end() })
  await new Promise<void>((ok) => server.listen(CRL_PORT, '127.0.0.1', ok))
})

beforeEach(() => { hits = 0 })

beforeAll(async () => {
  await clean()
  await prisma.user.upsert({ where: { id: SUPER }, create: { id: SUPER, name: '패스키 테스트 관리', email: EMAIL, role: 'SUPERADMIN' }, update: { role: 'SUPERADMIN', mustChangePassword: false } })
  await prisma.session.deleteMany({ where: { userId: SUPER } })
  const hash = await hashPassword(PW)
  await prisma.account.upsert({
    where: { id: `${SUPER}-cred` },
    create: { id: `${SUPER}-cred`, accountId: SUPER, providerId: 'credential', userId: SUPER, password: hash },
    update: { password: hash },
  })
  await prisma.appSetting.upsert({ where: { id: 1 }, create: { multiDevice: false }, update: { multiDevice: false } })
})

afterAll(async () => {
  await new Promise<void>((ok) => server.close(() => ok()))
  await clean()
  await prisma.$disconnect()
})

describe('패스키 등록 — 인증서가 포함된 응답은 증명문을 지우고 등록(R-320)', () => {
  it('apple 형식 x5c(폐기 목록 주소 있음) — 서버는 외부로 요청하지 않고 등록된다', async () => {
    const r = await register('apple', new Map<V, V>([['x5c', [CERT_DER]]]))
    expect(hits, '폐기 목록 주소로 요청이 나갔다').toBe(0)
    expect(r.status, r.code).toBe(200)
    expect(await prisma.passkey.count({ where: { userId: SUPER, credentialID: r.credId } })).toBe(1)
  })

  it('x5c 가 있는 packed(none 을 요청해도 증명을 돌려주는 인증기) — 등록되고 그 패스키로 기기 확인 로그인이 된다', async () => {
    const r = await register('packed', new Map<V, V>([['alg', -7], ['sig', Buffer.alloc(8)], ['x5c', [CERT_DER]]]))
    expect(hits).toBe(0)
    expect(r.status, r.code).toBe(200)
    await prisma.appSetting.update({ where: { id: 1 }, data: { multiDevice: true } })
    try {
      const login = await deviceLogin(r.credId, r.cred, r.dev)
      expect(login.status, login.body).toBe(200)
      expect(login.session).toBe(true)
    } finally {
      await prisma.appSetting.update({ where: { id: 1 }, data: { multiDevice: false } })
    }
  })

  it('해석할 수 없는 증명 객체는 등록 실패', async () => {
    const { auth } = await import('@/lib/auth')
    const base = process.env.BETTER_AUTH_URL!
    const cookie = await superCookie()
    const opt = await auth.handler(new Request(`${base}/api/auth/passkey/generate-register-options`, { headers: { cookie, origin: base } }))
    const both = [cookie, ...opt.headers.getSetCookie().map((c) => c.split(';')[0])].join('; ')
    const res = await auth.handler(new Request(`${base}/api/auth/passkey/verify-registration`, {
      method: 'POST', headers: { 'content-type': 'application/json', origin: base, cookie: both },
      body: JSON.stringify({ response: { id: 'x', rawId: 'x', type: 'public-key', clientExtensionResults: {}, response: { clientDataJSON: 'e30', attestationObject: 'v_8' } } }),
    }))
    expect(res.status).toBe(400)
    expect(((await res.json()) as { code?: string }).code).toBe(DEVICE_CODE_INVALID)
  })
})
