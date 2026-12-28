import { describe, expect, it } from 'vitest'
import { attestationDecision } from './attestation'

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
const AUTH = Uint8Array.from({ length: 70 }, (_, k) => (k * 7) & 0xff)
const att = (fmt: V, attStmt: V, extra: number[] = []) =>
  ({ id: 'cred', type: 'public-key', response: { clientDataJSON: 'cdj', transports: ['usb'], attestationObject: b64u([...enc(new Map<V, V>([['fmt', fmt], ['attStmt', attStmt], ['authData', AUTH]])), ...extra]) } })
const kind = (r: unknown) => attestationDecision(r).kind
const CERT = new Uint8Array([0x30, 0x03, 0x02, 0x01, 0x01])

describe('attestationDecision — 등록 응답의 증명(13-386 · 리뷰 R-320)', () => {
  it('none(증명문 비어 있음) · 인증서 없는 packed(자체 증명)는 그대로', () => {
    expect(kind(att('none', new Map()))).toBe('keep')
    expect(kind(att('packed', new Map<V, V>([['alg', -7], ['sig', new Uint8Array(64)]])))).toBe('keep')
  })
  it('인증서(x5c)가 있거나 다른 형식이면 증명문을 지운 none 으로 — authData 바이트 · 다른 칸은 그대로', () => {
    const cases: [V, Map<V, V>][] = [
      ...['packed', 'apple', 'fido-u2f', 'android-key', 'tpm'].map((f) => [f, new Map<V, V>([['alg', -7], ['sig', new Uint8Array(8)], ['x5c', [CERT]]])] as [V, Map<V, V>]),
      ['none', new Map<V, V>([['x5c', [CERT]]])],
      ['android-safetynet', new Map<V, V>([['ver', '1']])],
      ['packed', new Map<V, V>([['ecdaaKeyId', new Uint8Array(4)]])],
    ]
    const want = att('none', new Map()).response.attestationObject
    for (const [fmt, stmt] of cases) {
      const input = att(fmt, stmt)
      const d = attestationDecision(input)
      expect(d.kind, String(fmt)).toBe('strip')
      if (d.kind !== 'strip') continue
      const out = d.response as typeof input
      expect(out.response.attestationObject, String(fmt)).toBe(want)
      expect({ ...out, response: { ...out.response, attestationObject: '' } }).toEqual({ ...input, response: { ...input.response, attestationObject: '' } })
      // 바꾼 값을 다시 보면 그대로 둘 것이다
      expect(kind(out)).toBe('keep')
    }
  })
  it('해석할 수 없는 값은 거절 — 형식이 글자 아님 · authData 없음 · 뒤에 남는 바이트 · 같은 키 두 번 · 끝을 모르는 길이 · 잘린 값 · base64url 아님', () => {
    expect(kind(att(7, new Map()))).toBe('reject')
    expect(kind({ response: { attestationObject: b64u(enc(new Map<V, V>([['fmt', 'none'], ['attStmt', new Map()]]))) } })).toBe('reject')
    expect(kind({ response: { attestationObject: b64u(enc(new Map<V, V>([['fmt', 'none'], ['attStmt', new Map()], ['authData', new Uint8Array(10)]]))) } })).toBe('reject')
    expect(kind(att('none', new Map(), [0x00]))).toBe('reject')
    const dup = [0xa3, ...enc('fmt'), ...enc('none'), ...enc('fmt'), ...enc('packed'), ...enc('attStmt'), 0xa0]
    expect(kind({ response: { attestationObject: b64u(dup) } })).toBe('reject')
    expect(kind({ response: { attestationObject: b64u([0xbf, 0xff]) } })).toBe('reject')
    const ok = att('none', new Map()).response.attestationObject
    expect(kind({ response: { attestationObject: ok.slice(0, ok.length - 8) } })).toBe('reject')
    expect(kind({ response: { attestationObject: 'not base64url!' } })).toBe('reject')
    expect(kind({ response: {} })).toBe('reject')
    expect(kind(null)).toBe('reject')
  })
})
