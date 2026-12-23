'use client'

// 브라우저 쪽 기기 등록 키 · 패스키 의식(03-flows 1 "동시 로그인 · 멀티 디바이스", 13-348 · 리뷰 R-292).
// 기기 등록 키는 ECDSA P-256 이고 비밀키는 **추출 불가**로 만들어 IndexedDB 에만 둔다 — 서버 · 다른 저장소로 나가지 않는다.
// 패스키 창은 @simplewebauthn/browser 가 띄운다(06-tech-choices — 옵션 JSON 해석 · 응답 직렬화를 브라우저마다 맞춰 준다).

import { startAuthentication, startRegistration, WebAuthnError } from '@simplewebauthn/browser'
import {
  DEVICE_CODE_HEADER, DEVICE_KEY_HEADER, DEVICE_PUB_HEADER, thumbprintInput,
} from '@/core/domain/access/multi-device'

const DB = 'kitam-device'
const STORE = 'keys'

type Stored = { id: string; privateKey: CryptoKey; publicJwk: { kty: 'EC'; crv: 'P-256'; x: string; y: string } }

function b64u(bytes: ArrayBuffer | Uint8Array): string {
  const a = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes)
  let s = ''
  for (const b of a) s += String.fromCharCode(b)
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1)
    req.onupgradeneeded = () => req.result.createObjectStore(STORE, { keyPath: 'id' })
    req.onsuccess = () => resolve(req.result)
    req.onerror = () => reject(req.error)
  })
}

async function tx<T>(mode: IDBTransactionMode, run: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  const db = await open()
  try {
    return await new Promise<T>((resolve, reject) => {
      const r = run(db.transaction(STORE, mode).objectStore(STORE))
      r.onsuccess = () => resolve(r.result)
      r.onerror = () => reject(r.error)
    })
  } finally {
    db.close()
  }
}

/** 이 브라우저에 있는 기기 등록 키 id — IndexedDB 를 못 쓰면(사생활 보호 창 등) 빈 목록 */
export async function localDeviceIds(): Promise<string[]> {
  try {
    return (await tx('readonly', (s) => s.getAllKeys())).map(String)
  } catch {
    return []
  }
}

async function loadKey(id: string): Promise<Stored | null> {
  return ((await tx('readonly', (s) => s.get(id))) as Stored | undefined) ?? null
}

/** 새 기기 등록 키 — 저장은 등록이 맞은 뒤(`keepDeviceKey`) */
export async function newDeviceKey(): Promise<Stored> {
  const pair = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign', 'verify'])
  const jwk = await crypto.subtle.exportKey('jwk', pair.publicKey)
  const publicJwk = { kty: 'EC' as const, crv: 'P-256' as const, x: String(jwk.x), y: String(jwk.y) }
  const id = b64u(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(thumbprintInput(publicJwk))))
  return { id, privateKey: pair.privateKey, publicJwk }
}

export async function keepDeviceKey(k: Stored): Promise<void> {
  await tx('readwrite', (s) => s.put(k))
}

/** 서버가 이미 해제한 키 — 이 브라우저에서도 지운다 */
export async function dropDeviceKeys(ids: string[]): Promise<void> {
  for (const id of ids) await tx('readwrite', (s) => s.delete(id)).catch(() => undefined)
}

/** 일회용 값(challenge 문자열)에 서명 — WebCrypto ECDSA 의 결과는 r||s(64바이트)라 서버가 그대로 받는다 */
async function sign(k: Pick<Stored, 'id' | 'privateKey'>, challenge: string): Promise<string> {
  const sig = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, k.privateKey, new TextEncoder().encode(challenge))
  return `${k.id}.${b64u(sig)}`
}

/** 패스키 창을 사용자가 닫았거나 시간이 지났다 */
export function isCancelled(e: unknown): boolean {
  const name = e instanceof WebAuthnError ? (e.cause as { name?: string } | undefined)?.name ?? e.name : (e as { name?: string } | null)?.name
  return name === 'NotAllowedError' || name === 'AbortError' || (e instanceof WebAuthnError && e.code === 'ERROR_CEREMONY_ABORTED')
}

export type CeremonyResult = { ok: true } | { ok: false; status: number; code: string | null; cancelled?: boolean }

async function codeOf(res: Response): Promise<string | null> {
  const body = (await res.json().catch(() => null)) as { code?: unknown } | null
  return typeof body?.code === 'string' ? body.code : null
}

/** 서버가 받지 않은 패스키를 관리자(브라우저 · OS)에서 지우게 알린다 — 지원하는 브라우저만(Modern Web Guidance passkey-registration) */
async function signalUnknown(rpId: string | undefined, credentialId: string) {
  const pkc = PublicKeyCredential as unknown as { signalUnknownCredential?: (o: { rpId: string; credentialId: string }) => Promise<void> }
  if (rpId && typeof pkc.signalUnknownCredential === 'function') await pkc.signalUnknownCredential({ rpId, credentialId }).catch(() => undefined)
}

/** 기기 확인 로그인(순서 3) — 이 브라우저의 키 `keyId` 로. 성공이면 세션 쿠키가 생긴다 */
export async function deviceSignIn(keyId: string): Promise<CeremonyResult> {
  const key = await loadKey(keyId)
  if (!key) return { ok: false, status: 404, code: null }
  const opt = await fetch('/api/auth/passkey/generate-authenticate-options', { credentials: 'same-origin' })
  if (!opt.ok) return { ok: false, status: opt.status, code: await codeOf(opt) }
  const options = await opt.json()
  let response
  try {
    response = await startAuthentication({ optionsJSON: options })
  } catch (e) {
    return { ok: false, status: 0, code: null, cancelled: isCancelled(e) }
  }
  const res = await fetch('/api/auth/passkey/verify-authentication', {
    method: 'POST', credentials: 'same-origin',
    headers: { 'content-type': 'application/json', [DEVICE_KEY_HEADER]: await sign(key, String(options.challenge)) },
    body: JSON.stringify({ response }),
  })
  return res.ok ? { ok: true } : { ok: false, status: res.status, code: await codeOf(res) }
}

/**
 * 기기 등록(13-348 ④) — 새 기기 등록 키와 패스키를 만들어 서버에 보낸다. `code` 가 있으면 세션 없이(기기 등록 화면, 맞으면 세션이 생긴다),
 * 없으면 이 기기 등록(최고 관리자의 세션). 맞으면 키를 이 브라우저에 저장한다.
 */
export async function registerThisDevice(code: string | null): Promise<CeremonyResult & { keyId?: string }> {
  const key = await newDeviceKey()
  const codeHeader: Record<string, string> = code ? { [DEVICE_CODE_HEADER]: code } : {}
  const opt = await fetch('/api/auth/passkey/generate-register-options', { credentials: 'same-origin', headers: codeHeader })
  if (!opt.ok) return { ok: false, status: opt.status, code: await codeOf(opt) }
  const options = await opt.json()
  let response
  try {
    response = await startRegistration({ optionsJSON: options })
  } catch (e) {
    return { ok: false, status: 0, code: null, cancelled: isCancelled(e) }
  }
  const pub = b64u(new TextEncoder().encode(JSON.stringify(key.publicJwk)))
  const res = await fetch('/api/auth/passkey/verify-registration', {
    method: 'POST', credentials: 'same-origin',
    headers: {
      'content-type': 'application/json', ...codeHeader,
      [DEVICE_PUB_HEADER]: pub, [DEVICE_KEY_HEADER]: await sign(key, String(options.challenge)),
    },
    body: JSON.stringify(code ? { response, createSession: true } : { response }),
  })
  if (!res.ok) {
    await signalUnknown(options.rp?.id, response.id)
    return { ok: false, status: res.status, code: await codeOf(res) }
  }
  await keepDeviceKey(key)
  return { ok: true, keyId: key.id }
}
