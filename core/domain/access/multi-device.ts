// 동시 로그인 · 멀티 디바이스의 값(03-flows 1 "동시 로그인 · 멀티 디바이스", 03-decisions 13-348 · 리뷰 R-292).
// 라이브러리 없이 값과 판정만 둔다 — 해시 · 서명 검증은 core/app/access/device-key.ts.

/** 비밀번호(또는 회사 계정) 단계를 지났다는 서명한 쿠키. 계정 id · 들어온 길 · 만료만 든다 */
export const STEP_COOKIE = 'ledger_step'
/** 비밀번호 단계 뒤 패스키 확인 · 기기 등록까지 쓸 수 있는 시간 */
export const STEP_TTL_MS = 10 * 60 * 1000
/** 기기 등록 코드의 수명(13-348 ④) */
export const CODE_TTL_MS = 15 * 60 * 1000
/** 코드 길이 · 글자 — 헷갈리는 0 · O · 1 · I 를 뺀 영문 대문자 · 숫자 */
export const CODE_LENGTH = 8
export const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

/** 비밀번호가 맞았고 기기 확인이 남았다 — 403 본문 코드. 화면이 이어서 패스키 창을 띄운다 */
export const DEVICE_CHECK_REQUIRED = 'DEVICE_CHECK_REQUIRED'
/** 서버가 기기를 거절했다 — 로그인 화면 band "등록된 기기가 아닙니다 · 관리자에게 등록 코드 요청" */
export const DEVICE_NOT_REGISTERED = 'DEVICE_NOT_REGISTERED'
/** 등록 코드가 틀렸거나 지났거나 다른 계정의 것이다 — "코드가 맞지 않거나 만료됨" */
export const DEVICE_CODE_INVALID = 'DEVICE_CODE_INVALID'

/** 기기 등록 키를 보내는 요청 머리. 값은 `<기기 id>.<서명 base64url>` */
export const DEVICE_KEY_HEADER = 'x-device-key'
/** 등록 때 새 공개키(JWK 를 base64url 로) */
export const DEVICE_PUB_HEADER = 'x-device-pub'
/** 등록 코드 — 주소(쿼리)에 두지 않는다. 접근 로그에 남지 않게(절대 규칙 9) */
export const DEVICE_CODE_HEADER = 'x-device-code'

/** 앱이 세션을 끝낸 이유(login_log `ENDED` 줄의 failReason) */
export type EndReason = 'SIGNED_IN_ELSEWHERE' | 'DEVICE_REVOKED' | 'ACCOUNT_LOCKED'

/** 로그인 화면 주소의 `?ended=` 값 — 끝난 이유에서 화면의 band 를 고른다. 잠김은 band 없이 보낸다(막힌 사실을 밝히지 않는다) */
export function endedParam(reason: string | null | undefined): 'elsewhere' | 'revoked' | null {
  if (reason === 'SIGNED_IN_ELSEWHERE') return 'elsewhere'
  if (reason === 'DEVICE_REVOKED') return 'revoked'
  return null
}

/** 사람이 친 코드를 맞대기 전의 꼴로 — 붙임표 · 공백을 빼고 대문자로 */
export function normalizeCode(input: string): string {
  return input.replace(/[\s-]/g, '').toUpperCase()
}

/** 코드 꼴(8자 · 정한 글자만) — 꼴이 틀리면 DB 를 보지 않고 거절한다 */
export function isCodeShape(code: string): boolean {
  if (code.length !== CODE_LENGTH) return false
  for (const ch of code) if (!CODE_ALPHABET.includes(ch)) return false
  return true
}

/** 발급 창에 보이는 꼴 — 넷씩 끊는다(ABCD-EFGH) */
export function codeForDisplay(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`
}

/** 기기 등록 키의 공개키(ECDSA P-256 JWK) 꼴인지. 비밀 칸(d)이 들어 있으면 거절한다 — 비밀키가 서버로 오면 안 된다 */
export function isPublicP256Jwk(v: unknown): v is { kty: 'EC'; crv: 'P-256'; x: string; y: string } {
  if (!v || typeof v !== 'object') return false
  const o = v as Record<string, unknown>
  const b64 = /^[A-Za-z0-9_-]{43}$/ // 32바이트 좌표
  return o.kty === 'EC' && o.crv === 'P-256' && typeof o.x === 'string' && typeof o.y === 'string'
    && b64.test(o.x) && b64.test(o.y) && !('d' in o)
}

/** JWK 지문(RFC 7638)의 입력 — EC 는 crv · kty · x · y 를 이 순서로 공백 없이. 브라우저도 같은 글자를 만든다 */
export function thumbprintInput(jwk: { crv: string; kty: string; x: string; y: string }): string {
  return `{"crv":"${jwk.crv}","kty":"${jwk.kty}","x":"${jwk.x}","y":"${jwk.y}"}`
}

/** `x-device-key` 머리 값을 나눈다 — 꼴이 틀리면 null */
export function parseDeviceKeyHeader(v: string | null): { keyId: string; sig: string } | null {
  if (!v) return null
  const m = /^([A-Za-z0-9_-]{43})\.([A-Za-z0-9_-]{80,100})$/.exec(v)
  return m ? { keyId: m[1]!, sig: m[2]! } : null
}
