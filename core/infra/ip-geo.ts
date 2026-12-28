// IP → 국가 · 도시(03-flows 30 "판정", 06-tech-choices "IP 위치 DB", 리뷰 R-195). **IP 를 바깥으로 보내지 않는다** — 설치처가 내려받아 둔
// 오프라인 DB-IP Lite CSV(국가판 `ip_start,ip_end,country` 또는 도시판 `ip_start,ip_end,continent,country,stateprov,city,…`)를 읽는다.
// 파일은 저장소에 넣지 않는다(크기 · 매달 갱신 · CC BY 4.0 표시 의무). 위치는 서버 설정 `ACCESS_GEO_CSV`(.gz 도 됨).
//
// 한 번 가져올 때 찾을 IP 를 모아 파일을 **처음부터 끝까지 한 번** 읽는다 — 수백만 줄을 메모리에 올리지 않는다. 범위는 겹치지 않으므로
// 찾을 IP 를 정렬해 두고 줄마다 그 범위에 드는 IP 를 이분 탐색으로 고른다.

import { createReadStream, existsSync } from 'node:fs'
import { createGunzip } from 'node:zlib'
import { createInterface } from 'node:readline'
import { ipKey } from '@/core/domain/ip/addr'

export type Geo = { country: string; city: string | null }

/** 설치처가 둔 IP 위치 DB 경로. 없으면 판정하지 않는다(모두 "알 수 없음") */
export function geoSourcePath(): string | null {
  const p = process.env.ACCESS_GEO_CSV?.trim()
  return p && existsSync(p) ? p : null
}

/** CSV 한 줄의 칸 — 따옴표 안의 쉼표를 지킨다(도시 이름 "Mountain View" 꼴) */
function cells(line: string): string[] {
  const out: string[] = []
  let cell = ''
  let q = false
  for (let i = 0; i < line.length; i++) {
    const c = line[i]!
    if (q) {
      if (c === '"' && line[i + 1] === '"') { cell += '"'; i++ } else if (c === '"') q = false
      else cell += c
    } else if (c === '"') q = true
    else if (c === ',') { out.push(cell); cell = '' } else cell += c
  }
  out.push(cell)
  return out
}

/** 줄 하나 → 범위와 위치. 국가판(3칸)은 도시 없음, 도시판(6칸 이상)은 여섯째 칸이 도시 */
export function geoRow(line: string): { v: 4 | 6; lo: bigint; hi: bigint; geo: Geo } | null {
  const c = cells(line)
  if (c.length < 3) return null
  const lo = ipKey(c[0]!)
  const hi = ipKey(c[1]!)
  if (!lo || !hi || lo.v !== hi.v) return null
  const country = (c.length >= 6 ? c[3] : c[2])!.trim().toUpperCase()
  if (!/^[A-Z]{2}$/.test(country) || country === 'ZZ') return null
  const city = c.length >= 6 ? (c[5]!.trim() || null) : null
  return { v: lo.v, lo: lo.n, hi: hi.n, geo: { country, city } }
}

/**
 * 여러 IP 의 위치. 돌려주는 열쇠는 받은 IP 문자열 그대로이고, 못 찾으면 열쇠가 없다. `lines` 를 주면 파일 대신 그 줄을 읽는다(테스트용).
 */
export async function lookupGeo(ips: readonly string[], lines?: AsyncIterable<string> | Iterable<string>): Promise<Map<string, Geo>> {
  const out = new Map<string, Geo>()
  const want = { 4: [] as { n: bigint; raw: string }[], 6: [] as { n: bigint; raw: string }[] }
  for (const raw of new Set(ips)) {
    const k = ipKey(raw)
    if (k) want[k.v].push({ n: k.n, raw })
  }
  for (const v of [4, 6] as const) want[v].sort((a, b) => (a.n < b.n ? -1 : a.n > b.n ? 1 : 0))
  if (want[4].length + want[6].length === 0) return out
  let source = lines
  if (!source) {
    const path = geoSourcePath()
    if (!path) return out
    const file = createReadStream(path)
    source = createInterface({ input: path.endsWith('.gz') ? file.pipe(createGunzip()) : file, crlfDelay: Infinity })
  }
  for await (const line of source) {
    const r = geoRow(line)
    if (!r) continue
    const list = want[r.v]
    // 범위의 첫 IP 이상인 첫 자리
    let a = 0
    let b = list.length
    while (a < b) { const m = (a + b) >> 1; if (list[m]!.n < r.lo) a = m + 1; else b = m }
    for (let i = a; i < list.length && list[i]!.n <= r.hi; i++) out.set(list[i]!.raw, r.geo)
  }
  return out
}
