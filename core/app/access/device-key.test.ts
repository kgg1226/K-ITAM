// 기기 등록 키 서명 · 비밀번호 단계 쿠키(13-348) — DB 없이
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { generateKeyPairSync, sign } from 'node:crypto'
import { challengeOfClientData, deviceKeyIdOf, makeStepToken, parsePublicJwkHeader, readStepToken, verifyDeviceSignature } from './device-key'

const before = process.env.BETTER_AUTH_SECRET
beforeAll(() => { process.env.BETTER_AUTH_SECRET = 'unit-test-secret-0123456789abcdef' })
afterAll(() => { process.env.BETTER_AUTH_SECRET = before })

function pair() {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'P-256' })
  const jwk = publicKey.export({ format: 'jwk' }) as { kty: 'EC'; crv: 'P-256'; x: string; y: string }
  const signOf = (msg: string) => sign('sha256', Buffer.from(msg), { key: privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url')
  return { jwk: { kty: jwk.kty, crv: jwk.crv, x: jwk.x, y: jwk.y }, signOf }
}

describe('기기 서명', () => {
  it('같은 일회용 값에 대한 서명만 맞다 — 다른 값 · 다른 키 · 고친 서명은 틀리다', () => {
    const a = pair()
    const b = pair()
    const sig = a.signOf('challenge-1')
    expect(verifyDeviceSignature(JSON.stringify(a.jwk), 'challenge-1', sig)).toBe(true)
    expect(verifyDeviceSignature(JSON.stringify(a.jwk), 'challenge-2', sig)).toBe(false)
    expect(verifyDeviceSignature(JSON.stringify(b.jwk), 'challenge-1', sig)).toBe(false)
    const bent = Buffer.from(sig, 'base64url'); bent[5] ^= 1
    expect(verifyDeviceSignature(JSON.stringify(a.jwk), 'challenge-1', bent.toString('base64url'))).toBe(false)
    expect(verifyDeviceSignature('not json', 'challenge-1', sig)).toBe(false)
  })
  it('키 id 는 공개키 지문 — 브라우저와 같은 43자', () => {
    const a = pair()
    expect(deviceKeyIdOf(a.jwk)).toMatch(/^[A-Za-z0-9_-]{43}$/)
    expect(parsePublicJwkHeader(Buffer.from(JSON.stringify(a.jwk)).toString('base64url'))).toEqual(a.jwk)
    expect(parsePublicJwkHeader(Buffer.from(JSON.stringify({ ...a.jwk, d: a.jwk.x })).toString('base64url'))).toBeNull()
  })
  it('clientDataJSON 에서 일회용 값을 꺼낸다', () => {
    const cd = Buffer.from(JSON.stringify({ type: 'webauthn.get', challenge: 'abc', origin: 'https://ledger.example.com' })).toString('base64url')
    expect(challengeOfClientData(cd)).toBe('abc')
    expect(challengeOfClientData('%%%')).toBeNull()
  })
})

describe('비밀번호 단계 쿠키', () => {
  it('서명 · 만료를 본다', () => {
    const now = Date.UTC(2026, 11, 23, 0, 0, 0)
    const t = makeStepToken('user-1', 'password', now)
    expect(readStepToken(t, now + 60_000)).toMatchObject({ userId: 'user-1', method: 'password' })
    expect(readStepToken(t, now + 11 * 60_000)).toBeNull()
    const [body, mac] = t.split('.')
    const forged = Buffer.from(JSON.stringify({ u: 'user-2', m: 'password', e: now + 600_000 })).toString('base64url')
    expect(readStepToken(`${forged}.${mac}`, now)).toBeNull()
    expect(readStepToken(`${body}.${mac}x`, now)).toBeNull()
    expect(readStepToken(null, now)).toBeNull()
  })
})
