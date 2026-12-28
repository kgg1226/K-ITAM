// 기기 등록 키 서명 검증 · 비밀번호 단계 쿠키(03-flows 1 "동시 로그인 · 멀티 디바이스", 03-decisions 13-348 · 리뷰 R-292).
// 라이브러리 없이 node:crypto 만 쓴다. 비밀키는 브라우저 밖으로 나오지 않는다 — 서버는 공개키로 검증만 한다.

import { createHash, createHmac, createPublicKey, randomInt, timingSafeEqual, verify } from 'node:crypto'
import {
  CODE_ALPHABET, CODE_LENGTH, STEP_TTL_MS, isPublicP256Jwk, thumbprintInput,
} from '@/core/domain/access/multi-device'

const b64u = (b: Buffer) => b.toString('base64url')

/** 코드 · 토큰의 저장 꼴 — SHA-256 hex */
export const sha256Hex = (v: string) => createHash('sha256').update(v).digest('hex')

/** 공개키 JWK 의 지문(RFC 7638) — 등록 기기 id. 브라우저도 같은 값을 계산한다 */
export function deviceKeyIdOf(jwk: { crv: string; kty: string; x: string; y: string }): string {
  return b64u(createHash('sha256').update(thumbprintInput(jwk)).digest())
}

/** `x-device-pub` 머리(base64url JSON)를 공개키로 — 꼴이 틀리거나 비밀 칸이 있으면 null */
export function parsePublicJwkHeader(v: string | null): { kty: 'EC'; crv: 'P-256'; x: string; y: string } | null {
  if (!v || v.length > 400) return null
  try {
    const o = JSON.parse(Buffer.from(v, 'base64url').toString('utf8')) as unknown
    if (!isPublicP256Jwk(o)) return null
    return { kty: 'EC', crv: 'P-256', x: o.x, y: o.y }
  } catch {
    return null
  }
}

/**
 * 기기 서명이 맞는지 — ECDSA P-256 · SHA-256, 서명은 WebCrypto 꼴(r||s, IEEE P1363). 서명하는 글은 그 의식의 일회용 값
 * (WebAuthn challenge 문자열)이다. 공개키를 읽지 못하거나 서명 꼴이 틀리면 false — 던지지 않는다.
 */
export function verifyDeviceSignature(publicKeyJwk: string, message: string, signatureB64u: string): boolean {
  try {
    const key = createPublicKey({ key: JSON.parse(publicKeyJwk) as JsonWebKey, format: 'jwk' })
    const sig = Buffer.from(signatureB64u, 'base64url')
    if (sig.length !== 64) return false
    return verify('sha256', Buffer.from(message, 'utf8'), { key, dsaEncoding: 'ieee-p1363' }, sig)
  } catch {
    return false
  }
}

/** 새 등록 코드 — 정한 글자에서 고르게(randomInt 는 치우침이 없다) */
export function newDeviceCode(): string {
  let out = ''
  for (let i = 0; i < CODE_LENGTH; i++) out += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  return out
}

export type StepMethod = 'password' | 'company'
export type StepClaim = { userId: string; method: StepMethod; exp: number }

/** 쿠키 서명 열쇠 — Better Auth 비밀에서 용도를 붙여 따로 뽑는다(같은 비밀을 다른 용도에 그대로 쓰지 않는다) */
function stepKey(): Buffer {
  const secret = process.env.BETTER_AUTH_SECRET
  if (!secret) throw new Error('BETTER_AUTH_SECRET 이 없다')
  return createHmac('sha256', secret).update('ledger_step:v1').digest()
}

/** 비밀번호 단계를 지났다는 쿠키 값 — `<본문 base64url>.<HMAC base64url>` */
export function makeStepToken(userId: string, method: StepMethod, now = Date.now()): string {
  const body = b64u(Buffer.from(JSON.stringify({ u: userId, m: method, e: now + STEP_TTL_MS })))
  return `${body}.${b64u(createHmac('sha256', stepKey()).update(body).digest())}`
}

/** 쿠키 값을 읽는다 — 서명이 틀리거나 지났으면 null */
export function readStepToken(token: string | null | undefined, now = Date.now()): StepClaim | null {
  if (!token || token.length > 600) return null
  const dot = token.indexOf('.')
  if (dot < 1) return null
  const body = token.slice(0, dot)
  const mac = Buffer.from(token.slice(dot + 1), 'base64url')
  const want = createHmac('sha256', stepKey()).update(body).digest()
  if (mac.length !== want.length || !timingSafeEqual(mac, want)) return null
  try {
    const o = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as { u?: unknown; m?: unknown; e?: unknown }
    if (typeof o.u !== 'string' || typeof o.e !== 'number' || (o.m !== 'password' && o.m !== 'company')) return null
    if (o.e <= now) return null
    return { userId: o.u, method: o.m, exp: o.e }
  } catch {
    return null
  }
}

/** 클라이언트데이터(WebAuthn `clientDataJSON`, base64url)의 일회용 값 — 기기 서명이 이 값에 대한 것이어야 한다 */
export function challengeOfClientData(clientDataJSON: unknown): string | null {
  if (typeof clientDataJSON !== 'string' || clientDataJSON.length > 4000) return null
  try {
    const o = JSON.parse(Buffer.from(clientDataJSON, 'base64url').toString('utf8')) as { challenge?: unknown }
    return typeof o.challenge === 'string' && o.challenge.length > 0 ? o.challenge : null
  } catch {
    return null
  }
}
