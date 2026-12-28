// 패스키 등록 응답의 증명(attestation) 형식 판정 — 라이브러리 검증 전에 본다(03-decisions 13-386 · 리뷰 R-320).
// K-ITAM 은 증명을 요구하지 않으므로(attestationType "none") 정상 응답은 `none` 이거나 인증서 없는 `packed`(자체 증명)다.
// 인증서(`x5c`)가 있는 응답은 `@simplewebauthn/server` 13.3.3 의 인증서 경로 검증으로 들어가 공개 권고 GHSA-2g3p-m8c9-hhwh 의
// 동작(인증서에 적힌 폐기 목록 주소로 요청)을 일으킬 수 있으므로 그 전에 거절한다. 외부 라이브러리 없이 CBOR 를 읽는다.

/** 증명 객체가 이 크기를 넘으면 해석하지 않는다 — 정상 응답은 수백 바이트 ~ 수 KB */
const MAX_BYTES = 64 * 1024
/** 중첩 깊이 상한 — 정상 응답은 3단계 안쪽 */
const MAX_DEPTH = 8

type Cbor = { kind: 'uint'; v: number } | { kind: 'text'; v: string } | { kind: 'map'; v: Map<string, Cbor> } | { kind: 'other' }

class Bad extends Error {}

function reader(b: Uint8Array) {
  let i = 0
  const need = (n: number) => { if (i + n > b.length) throw new Bad() }
  const u8 = () => { need(1); return b[i++]! }
  function len(ai: number): number {
    if (ai < 24) return ai
    if (ai === 24) return u8()
    if (ai === 25) { need(2); const v = (b[i]! << 8) | b[i + 1]!; i += 2; return v }
    if (ai === 26) { need(4); const v = ((b[i]! << 24) >>> 0) + (b[i + 1]! << 16) + (b[i + 2]! << 8) + b[i + 3]!; i += 4; return v }
    // 8바이트 길이 · 끝을 모르는 길이(31)는 정상 응답에 없다 — 해석하지 않는다
    throw new Bad()
  }
  function item(depth: number): Cbor {
    if (depth > MAX_DEPTH) throw new Bad()
    const head = u8()
    const major = head >> 5
    const ai = head & 0x1f
    switch (major) {
      case 0: return { kind: 'uint', v: len(ai) }
      case 1: len(ai); return { kind: 'other' }
      case 2: { const n = len(ai); need(n); i += n; return { kind: 'other' } }
      case 3: {
        const n = len(ai); need(n)
        const v = new TextDecoder('utf-8', { fatal: true }).decode(b.subarray(i, i + n)); i += n
        return { kind: 'text', v }
      }
      case 4: { const n = len(ai); for (let k = 0; k < n; k++) item(depth + 1); return { kind: 'other' } }
      case 5: {
        const n = len(ai)
        const m = new Map<string, Cbor>()
        for (let k = 0; k < n; k++) {
          const key = item(depth + 1)
          const val = item(depth + 1)
          // 키는 글자이거나 정수(COSE)다 — 같은 키가 두 번 나오면 해석하지 않는다
          const name = key.kind === 'text' ? key.v : key.kind === 'uint' ? `#${key.v}` : null
          if (name === null || m.has(name)) throw new Bad()
          m.set(name, val)
        }
        return { kind: 'map', v: m }
      }
      case 6: len(ai); return item(depth + 1)
      default: {
        // 단순 값 · 실수 — 길이만큼 건너뛴다
        if (ai < 24) return { kind: 'other' }
        if (ai === 24) { u8(); return { kind: 'other' } }
        const n = ai === 25 ? 2 : ai === 26 ? 4 : ai === 27 ? 8 : -1
        if (n < 0) throw new Bad()
        need(n); i += n
        return { kind: 'other' }
      }
    }
  }
  return { item, done: () => i === b.length }
}

function fromBase64Url(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k)
  return out
}

/**
 * 등록 응답(`RegistrationResponseJSON`)의 증명 객체가 받아도 되는 형식인가.
 * `none`(증명문 비어 있음) · `x5c` 없는 `packed` 만 true. 그 밖의 형식 · 인증서 · 해석할 수 없는 값은 false.
 */
export function attestationAllowed(response: unknown): boolean {
  const raw = (response as { response?: { attestationObject?: unknown } } | null | undefined)?.response?.attestationObject
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > Math.ceil((MAX_BYTES * 4) / 3)) return false
  const bytes = fromBase64Url(raw)
  if (!bytes || bytes.length > MAX_BYTES) return false
  try {
    const r = reader(bytes)
    const top = r.item(0)
    if (!r.done() || top.kind !== 'map') return false
    const fmt = top.v.get('fmt')
    const stmt = top.v.get('attStmt')
    if (fmt?.kind !== 'text' || stmt?.kind !== 'map') return false
    if (fmt.v === 'none') return stmt.v.size === 0
    if (fmt.v === 'packed') return !stmt.v.has('x5c') && !stmt.v.has('ecdaaKeyId')
    return false
  } catch {
    return false
  }
}
