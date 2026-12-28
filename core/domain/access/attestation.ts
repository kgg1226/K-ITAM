// 패스키 등록 응답의 증명(attestation) 형식 판정 — 라이브러리 검증 전에 본다(03-decisions 13-386 · 리뷰 R-320).
// K-ITAM 은 증명을 요구하지 않으므로(attestationType "none") 정상 응답은 `none` 이거나 인증서 없는 `packed`(자체 증명)다.
// 인증서(`x5c`)가 있는 응답은 `@simplewebauthn/server` 13.3.3 의 인증서 경로 검증으로 들어가 공개 권고 GHSA-2g3p-m8c9-hhwh 의
// 동작(인증서에 적힌 폐기 목록 주소로 요청)을 일으킬 수 있다. 그런데 "none" 을 요청해도 증명을 그대로 돌려주는 인증기가 있다
// (예: Windows 의 Firefox 90 · 91 + USB 보안 키가 `packed` 를 반환, Mozilla 버그 1665466) — 거절하면 그 기기는 등록할 수 없다.
// 그래서 증명문을 지우고 `none`(빈 `attStmt`, `authData` 바이트 그대로)으로 바꿔 라이브러리에 넘긴다. 해석할 수 없는 값만 거절한다.
// 외부 라이브러리 없이 CBOR 를 읽고 쓴다.

/** 증명 객체가 이 크기를 넘으면 해석하지 않는다 — 정상 응답은 수백 바이트 ~ 수 KB */
const MAX_BYTES = 64 * 1024
/** 중첩 깊이 상한 — 정상 응답은 3단계 안쪽 */
const MAX_DEPTH = 8

type Cbor =
  | { kind: 'uint'; v: number } | { kind: 'text'; v: string } | { kind: 'bytes'; v: Uint8Array }
  | { kind: 'map'; v: Map<string, Cbor> } | { kind: 'other' }

class Bad extends Error {}

function fromBase64Url(s: string): Uint8Array | null {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) return null
  const bin = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4))
  const out = new Uint8Array(bin.length)
  for (let k = 0; k < bin.length; k++) out[k] = bin.charCodeAt(k)
  return out
}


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
      case 2: { const n = len(ai); need(n); const v = b.slice(i, i + n); i += n; return { kind: 'bytes', v } }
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

function toBase64Url(b: Uint8Array): string {
  let bin = ''
  for (let k = 0; k < b.length; k++) bin += String.fromCharCode(b[k]!)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

/** CBOR 머리(주 형식 · 길이) — 쓰는 값은 글자 · 바이트 · 맵뿐 */
function cborHead(major: number, n: number): number[] {
  if (n < 24) return [(major << 5) | n]
  if (n < 0x100) return [(major << 5) | 24, n]
  if (n < 0x10000) return [(major << 5) | 25, n >> 8, n & 0xff]
  return [(major << 5) | 26, (n >>> 24) & 0xff, (n >> 16) & 0xff, (n >> 8) & 0xff, n & 0xff]
}
const cborText = (t: string) => { const u = new TextEncoder().encode(t); return [...cborHead(3, u.length), ...u] }

/** `{ fmt: "none", attStmt: {}, authData }` — 키 순서는 CTAP2 정규 순서(짧은 키 먼저)와 같다 */
function noneAttestation(authData: Uint8Array): Uint8Array {
  return Uint8Array.from([
    0xa3, ...cborText('fmt'), ...cborText('none'), ...cborText('attStmt'), 0xa0,
    ...cborText('authData'), ...cborHead(2, authData.length), ...authData,
  ])
}

export type AttestationDecision =
  /** 그대로 넘긴다 — `none`(빈 증명문) · 인증서 없는 `packed`(자체 증명) */
  | { kind: 'keep' }
  /** 증명문을 지운 등록 응답으로 바꿔 넘긴다 — 인증서가 있거나 다른 형식 */
  | { kind: 'strip'; response: Record<string, unknown> }
  /** 해석할 수 없는 값 — 등록 실패 */
  | { kind: 'reject' }

/**
 * 등록 응답(`RegistrationResponseJSON`)의 증명 객체를 판정한다.
 * `none`(증명문 비어 있음) · `x5c` · `ecdaaKeyId` 없는 `packed` 는 그대로, 그 밖의 형식이나 인증서가 있으면 `none` 으로 바꾼 응답,
 * 해석할 수 없으면(형식 · 증명문 · `authData` 가 없거나 꼴이 틀림 · 크기 · 깊이 상한) 거절.
 */
export function attestationDecision(response: unknown): AttestationDecision {
  const res = response as { response?: { attestationObject?: unknown } } | null | undefined
  const raw = res?.response?.attestationObject
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > Math.ceil((MAX_BYTES * 4) / 3)) return { kind: 'reject' }
  const bytes = fromBase64Url(raw)
  if (!bytes || bytes.length > MAX_BYTES) return { kind: 'reject' }
  try {
    const r = reader(bytes)
    const top = r.item(0)
    if (!r.done() || top.kind !== 'map') return { kind: 'reject' }
    const fmt = top.v.get('fmt')
    const stmt = top.v.get('attStmt')
    const authData = top.v.get('authData')
    if (fmt?.kind !== 'text' || stmt?.kind !== 'map' || authData?.kind !== 'bytes' || authData.v.length < 37) return { kind: 'reject' }
    if (fmt.v === 'none' && stmt.v.size === 0) return { kind: 'keep' }
    if (fmt.v === 'packed' && !stmt.v.has('x5c') && !stmt.v.has('ecdaaKeyId')) return { kind: 'keep' }
    const inner = res!.response as Record<string, unknown>
    return { kind: 'strip', response: { ...(res as Record<string, unknown>), response: { ...inner, attestationObject: toBase64Url(noneAttestation(authData.v)) } } }
  } catch {
    return { kind: 'reject' }
  }
}
