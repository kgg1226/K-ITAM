// 순수 함수. DB 도 프레임워크도 모른다. IPv4 만 다룬다.

export function toInt(ip: string): number | null {
  const parts = ip.split('.')
  if (parts.length !== 4) return null
  let n = 0
  for (const s of parts) {
    const v = Number(s)
    if (!Number.isInteger(v) || v < 0 || v > 255) return null
    n = (n << 8) | v
  }
  return n >>> 0
}

export function inCidr(ip: string, cidr: string): boolean {
  const [base, bitsRaw] = cidr.split('/')
  const bits = bitsRaw === undefined ? 32 : Number(bitsRaw)
  if (!Number.isInteger(bits) || bits < 0 || bits > 32) return false
  const a = toInt(ip)
  const b = toInt(base)
  if (a === null || b === null) return false
  if (bits === 0) return true
  const mask = (0xffffffff << (32 - bits)) >>> 0
  return (a & mask) === (b & mask)
}

export function isAllowed(ip: string | null, cidrs: string[]): boolean {
  if (!ip) return false
  return cidrs.some((c) => inCidr(ip, c))
}

/** 허용 목록에 받는 가장 넓은 대역. `/0` 처럼 넓게 적으면 켜져 있어도 아무것도 막지 않는다. */
export const MIN_PREFIX = 8

const fromInt = (n: number) => [24, 16, 8, 0].map((s) => (n >>> s) & 255).join('.')

/**
 * 사람이 적은 값을 저장할 모양으로 맞춘다. 단일 주소는 `/32` 를 붙이고, 대역은 네트워크 주소로
 * 내린다(`10.1.2.3/24` → `10.1.2.0/24`) — 같은 대역이 두 모양으로 들어가 중복을 못 알아보지 않게.
 * IPv4 가 아니거나 `/8` 보다 넓으면 `null`.
 */
export function normalizeCidr(raw: string): string | null {
  const m = /^(\d{1,3}(?:\.\d{1,3}){3})(?:\/(\d{1,2}))?$/.exec(raw.trim())
  if (!m) return null
  const n = toInt(m[1]!)
  if (n === null) return null
  const bits = m[2] === undefined ? 32 : Number(m[2])
  if (bits < MIN_PREFIX || bits > 32) return null
  const mask = (0xffffffff << (32 - bits)) >>> 0
  return `${fromInt((n & mask) >>> 0)}/${bits}`
}
