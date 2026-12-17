// IP 주소를 수로 — 접속 위치 기록(03-flows 30, 리뷰 R-195)의 IP 위치 DB 범위 찾기와 사설 주소 가리기. 순수 함수만(절대 규칙 5).

/** IP 를 수와 갈래로 — IPv4 · IPv6(`::` 줄임 · 끝의 IPv4 꼴 포함). 아니면 null. IPv4 대응 IPv6(`::ffff:a.b.c.d`)은 IPv4 로 본다 */
export function ipKey(raw: string): { v: 4 | 6; n: bigint; text: string } | null {
  const s = raw.trim()
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(s)
  if (v4) {
    const parts = v4.slice(1).map(Number)
    if (parts.some((p) => p > 255) || v4.slice(1).some((p) => p.length > 1 && p.startsWith('0'))) return null
    return { v: 4, n: BigInt(parts.reduce((a, p) => a * 256 + p, 0)), text: parts.join('.') }
  }
  if (!/^[0-9a-fA-F:.]+$/.test(s) || !s.includes(':')) return null
  let head = s
  let tail: number[] = []
  const dotted = /(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(s)
  if (dotted) {
    const four = ipKey(dotted[1]!)
    if (!four || four.v !== 4) return null
    const n = Number(four.n)
    tail = [Math.floor(n / 65536), n % 65536]
    head = s.slice(0, -dotted[1]!.length)
    if (head.endsWith(':') && !head.endsWith('::')) head = head.slice(0, -1)
  }
  const halves = head.split('::')
  if (halves.length > 2) return null
  const words = (x: string) => (x === '' ? [] : x.split(':'))
  const a = words(halves[0]!)
  const b = halves.length === 2 ? words(halves[1]!) : []
  if ([...a, ...b].some((w) => !/^[0-9a-fA-F]{1,4}$/.test(w))) return null
  const fill = 8 - a.length - b.length - tail.length
  if (halves.length === 1 ? fill !== 0 : fill < 1) return null
  const all = [...a.map((w) => parseInt(w, 16)), ...Array(halves.length === 2 ? fill : 0).fill(0), ...b.map((w) => parseInt(w, 16)), ...tail]
  const n = all.reduce((acc, w) => (acc << 16n) + BigInt(w), 0n)
  if (n >> 32n === 0xffffn) {
    const v4n = n & 0xffffffffn
    return { v: 4, n: v4n, text: [24n, 16n, 8n, 0n].map((sh) => String((v4n >> sh) & 255n)).join('.') }
  }
  return { v: 6, n, text: all.map((w) => w.toString(16)).join(':') }
}

const V4_PRIVATE: [bigint, number][] = [
  [0x0a000000n, 8], [0xac100000n, 12], [0xc0a80000n, 16], [0x7f000000n, 8], [0xa9fe0000n, 16], [0x64400000n, 10], [0n, 8],
]

/** 사설 · 되돌이 · 연결 국한 주소 — 위치를 판정하지 않는다("알 수 없음", 03-flows 30) */
export function isPrivateIp(k: { v: 4 | 6; n: bigint }): boolean {
  if (k.v === 4) return V4_PRIVATE.some(([base, len]) => k.n >> BigInt(32 - len) === base >> BigInt(32 - len))
  return k.n === 1n || k.n >> 121n === 0x7en /* fc00::/7 */ || k.n >> 118n === 0x3fan /* fe80::/10 */
}

