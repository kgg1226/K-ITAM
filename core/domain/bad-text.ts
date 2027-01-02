/**
 * 저장할 수 없는 글자 판정(03-decisions 13-427 · 리뷰 R-384). PostgreSQL 의 text 는 널 문자(U+0000)와 짝이 없는 서로게이트(깨진 UTF-16)를
 * 받지 않는다 — 그대로 내려가면 500 이 된다. JSON 값 안의 모든 글자(객체의 키 포함)를 본다.
 */
const LONE_SURROGATE = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/

export function isBadText(s: string): boolean {
  return s.includes('\u0000') || LONE_SURROGATE.test(s)
}

export function hasBadText(v: unknown, depth = 0): boolean {
  if (depth > 64) return false
  if (typeof v === 'string') return isBadText(v)
  if (Array.isArray(v)) return v.some((x) => hasBadText(x, depth + 1))
  if (v !== null && typeof v === 'object') {
    return Object.entries(v).some(([k, x]) => isBadText(k) || hasBadText(x, depth + 1))
  }
  return false
}
