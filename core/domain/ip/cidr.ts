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
