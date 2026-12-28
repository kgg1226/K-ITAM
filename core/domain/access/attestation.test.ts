import { describe, expect, it } from 'vitest'
import { attestationAllowed } from './attestation'

// 테스트용 최소 CBOR 쓰기 — 정수 · 글자 · 바이트 · 배열 · 맵
type V = number | string | Uint8Array | V[] | Map<V, V>
function head(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n]
  if (n < 256) return [(major << 5) | 24, n]
  return [(major << 5) | 25, n >> 8, n & 255]
}
function enc(v: V): number[] {
  if (typeof v === 'number') return v >= 0 ? head(0, v) : head(1, -1 - v)
  if (typeof v === 'string') { const t = [...new TextEncoder().encode(v)]; return [...head(3, t.length), ...t] }
  if (v instanceof Uint8Array) return [...head(2, v.length), ...v]
  if (Array.isArray(v)) return [...head(4, v.length), ...v.flatMap(enc)]
  return [...head(5, v.size), ...[...v].flatMap(([k, x]) => [...enc(k), ...enc(x)])]
}
const b64u = (bytes: number[]) => btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
const att = (fmt: V, attStmt: V, extra: number[] = []) =>
  ({ response: { attestationObject: b64u([...enc(new Map<V, V>([['fmt', fmt], ['attStmt', attStmt], ['authData', new Uint8Array(37)]])), ...extra]) } })
const CERT = new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x01])

describe('attestationAllowed — 등록 응답의 증명 형식(13-386 · 리뷰 R-320)', () => {
  it('none(증명문 비어 있음) · 인증서 없는 packed(자체 증명)는 통과', () => {
    expect(attestationAllowed(att('none', new Map()))).toBe(true)
    expect(attestationAllowed(att('packed', new Map<V, V>([['alg', -7], ['sig', new Uint8Array(64)]])))).toBe(true)
  })
  it('인증서(x5c)가 있으면 형식과 관계없이 거절', () => {
    for (const fmt of ['packed', 'apple', 'fido-u2f', 'android-key', 'tpm']) {
      expect(attestationAllowed(att(fmt, new Map<V, V>([['alg', -7], ['sig', new Uint8Array(8)], ['x5c', [CERT]]]))), fmt).toBe(false)
    }
  })
  it('none 인데 증명문이 비어 있지 않거나, 알 수 없는 형식 · 인증서 없는 다른 형식은 거절', () => {
    expect(attestationAllowed(att('none', new Map<V, V>([['x5c', [CERT]]])))).toBe(false)
    expect(attestationAllowed(att('android-safetynet', new Map<V, V>([['ver', '1']])))).toBe(false)
    expect(attestationAllowed(att('packed', new Map<V, V>([['ecdaaKeyId', new Uint8Array(4)]])))).toBe(false)
    expect(attestationAllowed(att(7, new Map()))).toBe(false)
  })
  it('해석할 수 없는 값은 거절 — 뒤에 남는 바이트 · 같은 키 두 번 · 끝을 모르는 길이 · 잘린 값 · base64url 아님', () => {
    expect(attestationAllowed(att('none', new Map(), [0x00]))).toBe(false)
    const dup = [0xa3, ...enc('fmt'), ...enc('none'), ...enc('fmt'), ...enc('packed'), ...enc('attStmt'), 0xa0]
    expect(attestationAllowed({ response: { attestationObject: b64u(dup) } })).toBe(false)
    expect(attestationAllowed({ response: { attestationObject: b64u([0xbf, 0xff]) } })).toBe(false)
    const ok = att('none', new Map()).response.attestationObject
    expect(attestationAllowed({ response: { attestationObject: ok.slice(0, ok.length - 8) } })).toBe(false)
    expect(attestationAllowed({ response: { attestationObject: 'not base64url!' } })).toBe(false)
    expect(attestationAllowed({ response: {} })).toBe(false)
    expect(attestationAllowed(null)).toBe(false)
  })
})
