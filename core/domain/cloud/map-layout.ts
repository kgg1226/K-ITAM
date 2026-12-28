// 클라우드 네트워크 구성도의 배치(03-flows 43 "배치" · "묶음", 기준 그림 docs/design/mockup/cloud-map-1223/README.md v1.0).
// **DB · 네트워크 · 외부 라이브러리를 import 하지 않는다**(절대 규칙 5). 같은 저장분 · 같은 폭이면 늘 같은 그림이다.
//
// 화면 글(종류 이름 · "서버 n대" · "외 n개")은 넣지 않는다 — 값만 돌려주고 화면이 locales 로 적는다.

import { INTERNET, mapEdges, openButUnreachable, type CloudMapData, type MapEdge, type MapNodeKind } from './map'

// ── 규격(README "배치" · "화살표") ──────────────────────────────

export const GEO = {
  internetW: 72,
  internetH: 32,
  corridor: 40,
  vpcPad: 16,
  vpcHead: 40,
  vpcGap: 20,
  bandHead: 28,
  bandGap: 16,
  bandPad: 10,
  boxH: 48,
  boxGap: 8,
  minCol: 128,
  trunkStep: 7,
  /** 한 칸에 그리는 상자 수 — 넘으면 넷째 자리에 "외 n개" */
  cellMax: 3,
  /** 같은 묶음으로 합치는 최소 대수 */
  groupMin: 3,
  /** 한 통로의 줄기가 이 수 이상이면 "연결 n" 하나 */
  bundleMin: 4,
  /** 이 수를 넘는 VPC 는 접는다(13-350 ③) */
  vpcMax: 5,
} as const

export type Rect = { x: number; y: number; w: number; h: number }

export type MapBox = Rect & {
  key: string
  kind: MapNodeKind
  /** 이 상자에 든 자원 ID — 묶음 · "외 n개" 면 여럿 */
  ids: string[]
  /** 이름 — 묶음이면 `bundleName`(범위 이름 · 공통 앞부분) 또는 null(화면이 "첫 이름 외 n" 으로) */
  name: string | null
  firstName: string
  col: 1 | 2 | 3 | 4
  subnetId: string
  /** 여러 서브넷에 걸친 로드 밸런서 · DB 의 가용 영역 글자("a" · "c") */
  azs: string[]
  /** 묶음(겹친 상자) · "외 n개" */
  group: boolean
  more: boolean
  /** 원장 자산(하나일 때만) — 없으면 점선 "원장 없음" */
  assetId: string | null
  missing: boolean
  exposed: boolean
  /** 모든 주소 허용 규칙이 있지만 인터넷에서 닿지 않음 */
  open: boolean
}

export type MapBand = Rect & { subnetId: string; name: string | null; az: string | null; cidr: string | null; public: boolean }
export type MapVpcBox = Rect & { id: string; name: string | null; cidr: string | null; servers: number; bands: MapBand[] }
export type MapArrow = { from: string; to: string; ports: string[]; points: [number, number][] }
export type MapBundle = Rect & { corridorX: number; edges: { from: string; to: string; ports: string[] }[] }
export type MapPeer = { a: string; b: string; x: number; y1: number; y2: number }

export type MapLayout = {
  width: number
  height: number
  internet: Rect
  vpcs: MapVpcBox[]
  boxes: MapBox[]
  arrows: MapArrow[]
  bundles: MapBundle[]
  peers: MapPeer[]
  /** 접은 VPC 수 */
  hiddenVpcs: number
  counts: { vpcs: number; subnets: number; servers: number; lbs: number; dbs: number; missing: number }
}

// ── 이름 ────────────────────────────────────────────────────────

/** "웹 서버 01" … "웹 서버 06" → "웹 서버 01~06". 공통 앞부분 + 숫자 끝이 아니면 null */
export function nameRange(names: readonly string[]): string | null {
  if (names.length < 2) return null
  const m = names.map((n) => /^(.*?)(\d+)$/.exec(n))
  if (m.some((x) => !x)) return null
  const prefix = m[0]![1]!
  if (!prefix.trim() || m.some((x) => x![1] !== prefix)) return null
  const nums = m.map((x) => x![2]!).sort((a, b) => Number(a) - Number(b) || a.localeCompare(b))
  // 번호가 이어질 때만 범위 — 빠진 번호가 있으면 "1~8" 이 든 대수와 맞지 않는다(그때는 "첫 이름 외 n")
  if (nums.some((n, i) => i > 0 && Number(n) !== Number(nums[i - 1]) + 1)) return null
  return `${prefix}${nums[0]}~${nums[nums.length - 1]}`
}

/**
 * 묶음 상자 이름(13-352 ②) — 이어지는 번호면 "웹 서버 01~06", 아니면 공통 앞부분("업무 서버"), 그것도 없으면 null("첫 이름 외 n").
 * 공통 앞부분은 앞에서부터 같은 글자를 잘라 끝의 공백 · `-` · `_` 를 지운 것. 모든 이름이 그 자리에서 숫자를 이어 가면
 * 숫자 중간에서 자른 것이므로("웹 서버 0" + "1" · "6") 끝 숫자도 지운다.
 */
export function bundleName(names: readonly string[]): string | null {
  if (names.length < 2) return null
  const range = nameRange(names)
  if (range) return range
  let n = 0
  const first = names[0]!
  while (n < first.length && names.every((x) => x[n] === first[n])) n++
  let prefix = first.slice(0, n)
  if (/\d$/.test(prefix) && names.every((x) => /\d/.test(x[n] ?? ''))) prefix = prefix.replace(/\d+$/, '')
  prefix = prefix.replace(/[\s_-]+$/, '')
  return prefix ? prefix : null
}

const azLetter = (az: string | null): string => (az ? az.slice(-1) : '')
const byName = (a: { name: string | null; id: string }, b: { name: string | null; id: string }) =>
  (a.name ?? a.id).localeCompare(b.name ?? b.id, 'ko') || a.id.localeCompare(b.id)

// ── 배치 ────────────────────────────────────────────────────────

type Node = { id: string; kind: MapNodeKind; name: string | null; subnetIds: string[]; groupIds: string[] }

/** 인터넷에서 화살표를 따라간 가장 짧은 걸음 수 */
function steps(edges: readonly MapEdge[]): Map<string, number> {
  const out = new Map<string, string[]>()
  for (const e of edges) out.set(e.from, [...(out.get(e.from) ?? []), e.to])
  const dist = new Map<string, number>([[INTERNET, 0]])
  const q = [INTERNET]
  while (q.length) {
    const cur = q.shift()!
    for (const n of out.get(cur) ?? []) {
      if (dist.has(n)) continue
      dist.set(n, dist.get(cur)! + 1)
      q.push(n)
    }
  }
  return dist
}

export type LayoutInput = {
  map: CloudMapData
  /** 자원 ID → 원장 자산 ID */
  ledger: ReadonlyMap<string, string>
  /** 외부 공개 판정(42)이 본 자원 ID */
  exposed: ReadonlySet<string>
  /** 그림 영역 폭(px) */
  width: number
  /** 접은 VPC 도 펼친다 */
  allVpcs?: boolean
}

export function layoutCloudMap(input: LayoutInput): MapLayout {
  const { map, ledger, exposed } = input
  const edges = mapEdges(map)
  const open = openButUnreachable(map)
  const dist = steps(edges)

  // 서브넷 순서 — VPC 안에서 공개 위 · 비공개 아래, 같은 종류는 가용 영역 이름 순
  const subnetsOf = new Map<string, CloudMapData['subnets']>()
  for (const s of map.subnets) subnetsOf.set(s.vpcId, [...(subnetsOf.get(s.vpcId) ?? []), s])
  for (const list of subnetsOf.values()) {
    list.sort((a, b) => Number(b.public) - Number(a.public) || (a.az ?? '').localeCompare(b.az ?? '') || a.id.localeCompare(b.id))
  }
  const order = new Map<string, number>()
  for (const list of subnetsOf.values()) list.forEach((s, i) => order.set(s.id, i))
  const subnetById = new Map(map.subnets.map((s) => [s.id, s]))
  const firstSubnet = (ids: readonly string[]) => [...ids].filter((i) => subnetById.has(i)).sort((a, b) => (order.get(a)! - order.get(b)!))[0]!

  const nodes: Node[] = [
    ...map.servers.map((s) => ({ id: s.id, kind: 'SERVER' as const, name: s.name, subnetIds: [s.subnetId!], groupIds: s.groupIds })),
    ...map.lbs.map((l) => ({ id: l.id, kind: 'LB' as const, name: l.name, subnetIds: l.subnetIds, groupIds: l.groupIds })),
    ...map.dbs.map((d) => ({ id: d.id, kind: 'DB' as const, name: d.name, subnetIds: d.subnetIds, groupIds: d.groupIds })),
  ].filter((n) => n.subnetIds.some((s) => subnetById.has(s))).sort(byName)

  const colOf = (n: Node): 1 | 2 | 3 | 4 => {
    if (n.kind === 'DB') return 4
    const d = dist.get(n.id)
    if (d === undefined) return subnetById.get(firstSubnet(n.subnetIds))!.public ? 1 : 2
    return Math.min(Math.max(d, 1), 3) as 1 | 2 | 3
  }

  // 묶음 — 같은 서브넷 · 같은 보안 그룹 · 같은 화살표, 외부 공개 · 원장 없음이 아닌 서버 3대 이상(README "묶음")
  const inOf = new Map<string, string[]>()
  const outOf = new Map<string, string[]>()
  for (const e of edges) {
    inOf.set(e.to, [...(inOf.get(e.to) ?? []), `${e.from}:${e.ports.join(',')}`])
    outOf.set(e.from, [...(outOf.get(e.from) ?? []), `${e.to}:${e.ports.join(',')}`])
  }
  const cells = new Map<string, { subnetId: string; col: 1 | 2 | 3 | 4; units: Node[][] }>()
  const cellKey = (s: string, c: number) => `${s}#${c}`
  const candidates = new Map<string, Node[]>()
  const singles: Node[] = []
  for (const n of nodes) {
    const solo = n.kind !== 'SERVER' || exposed.has(n.id) || !ledger.has(n.id)
    if (solo) { singles.push(n); continue }
    const k = `${n.subnetIds[0]}|${n.groupIds.join(',')}`
    candidates.set(k, [...(candidates.get(k) ?? []), n])
  }
  const units: Node[][] = singles.map((n) => [n])
  for (const list of candidates.values()) {
    const self = new Set(list.map((n) => n.id))
    const sig = (n: Node) => {
      const norm = (xs: string[] | undefined) => (xs ?? []).map((x) => (self.has(x.split(':')[0]!) ? `*:${x.split(':')[1]}` : x)).sort().join('|')
      return `${norm(inOf.get(n.id))}>${norm(outOf.get(n.id))}`
    }
    const bySig = new Map<string, Node[]>()
    for (const n of list) bySig.set(sig(n), [...(bySig.get(sig(n)) ?? []), n])
    for (const g of bySig.values()) {
      if (g.length >= GEO.groupMin) units.push(g)
      else for (const n of g) units.push([n])
    }
  }
  units.sort((a, b) => byName(a[0]!, b[0]!))
  for (const u of units) {
    const n = u[0]!
    const subnetId = firstSubnet(n.subnetIds)
    const col = colOf(n)
    const k = cellKey(subnetId, col)
    const c = cells.get(k) ?? { subnetId, col, units: [] }
    c.units.push(u)
    cells.set(k, c)
  }

  // VPC 순서 · 접기
  const vpcs = [...map.vpcs].sort(byName)
  const shown = input.allVpcs ? vpcs : vpcs.slice(0, GEO.vpcMax)

  // 폭 — 열 폭은 화면 폭에서 나누고, 최소보다 좁으면 그림이 넓어진다(가로 스크롤)
  const left = GEO.internetW + GEO.corridor
  const colW = Math.max(GEO.minCol, Math.floor((input.width - left - 2 * GEO.vpcPad - 3 * GEO.corridor) / 4))
  const vpcW = 4 * colW + 3 * GEO.corridor + 2 * GEO.vpcPad
  const width = left + vpcW
  const colX = (c: number) => left + GEO.vpcPad + (c - 1) * (colW + GEO.corridor)

  const boxes: MapBox[] = []
  const boxOfId = new Map<string, string>()
  const vpcBoxes: MapVpcBox[] = []
  let y = 0
  for (const v of shown) {
    const vy = y
    let by = vy + GEO.vpcHead
    const bands: MapBand[] = []
    for (const s of subnetsOf.get(v.id) ?? []) {
      const rows = Math.max(1, ...[1, 2, 3, 4].map((c) => Math.min(cells.get(cellKey(s.id, c))?.units.length ?? 0, GEO.cellMax + 1)))
      const h = GEO.bandHead + rows * (GEO.boxH + GEO.boxGap) - GEO.boxGap + GEO.bandPad
      bands.push({ subnetId: s.id, name: s.name, az: s.az, cidr: s.cidr, public: s.public, x: left + GEO.vpcPad / 2, y: by, w: vpcW - GEO.vpcPad, h })
      for (const c of [1, 2, 3, 4] as const) {
        const cell = cells.get(cellKey(s.id, c))
        if (!cell) continue
        const visible = cell.units.length > GEO.cellMax + 1 ? cell.units.slice(0, GEO.cellMax) : cell.units
        const rest = cell.units.slice(visible.length)
        const place = (u: Node[], i: number, more: boolean) => {
          const first = u[0]!
          const ids = u.map((n) => n.id)
          const key = more ? `more:${s.id}:${c}` : u.length > 1 ? `group:${ids[0]}` : ids[0]!
          const node = map.lbs.find((l) => l.id === first.id) ?? map.dbs.find((d) => d.id === first.id)
          const azs = !more && node && 'subnetIds' in node && node.subnetIds.length > 1
            ? [...new Set(node.subnetIds.map((x) => azLetter(subnetById.get(x)?.az ?? null)).filter(Boolean))].sort()
            : []
          const single = ids.length === 1
          boxes.push({
            key, kind: first.kind, ids, name: single ? first.name : more ? null : bundleName(u.map((n) => n.name ?? n.id)),
            firstName: first.name ?? first.id, col: c, subnetId: s.id, azs, group: !single && !more, more,
            assetId: single ? ledger.get(first.id) ?? null : null,
            missing: single && !ledger.has(first.id),
            exposed: single && exposed.has(first.id),
            open: single && open.has(first.id),
            x: colX(c), y: by + GEO.bandHead + i * (GEO.boxH + GEO.boxGap), w: colW, h: GEO.boxH,
          })
          for (const id of ids) boxOfId.set(id, key)
        }
        visible.forEach((u, i) => place(u, i, false))
        if (rest.length > 0) place(rest.flat(), visible.length, true)
      }
      by += h + GEO.bandGap
    }
    const vh = Math.max(by - GEO.bandGap, vy + GEO.vpcHead) - vy + GEO.vpcPad / 2
    const servers = map.servers.filter((x) => x.vpcId === v.id).length
    vpcBoxes.push({ id: v.id, name: v.name, cidr: v.cidr, servers, bands, x: left, y: vy, w: vpcW, h: vh })
    y = vy + vh + GEO.vpcGap
  }
  const height = Math.max(y - GEO.vpcGap, GEO.internetH)
  const internet: Rect = { x: 0, y: Math.max(0, Math.min(GEO.vpcHead, height - GEO.internetH)), w: GEO.internetW, h: GEO.internetH }

  // 화살표 — 상자 단위로 합친다. 접힌 VPC 쪽 끝은 그리지 않는다
  const boxByKey = new Map(boxes.map((b) => [b.key, b]))
  const merged = new Map<string, { from: string; to: string; ports: Set<string> }>()
  for (const e of edges) {
    const f = e.from === INTERNET ? INTERNET : boxOfId.get(e.from)
    const t = boxOfId.get(e.to)
    if (!f || !t || f === t) continue
    const k = `${f}\u0000${t}`
    const m = merged.get(k) ?? { from: f, to: t, ports: new Set<string>() }
    for (const p of e.ports) m.ports.add(p)
    merged.set(k, m)
  }
  const list = [...merged.values()].map((m) => ({ from: m.from, to: m.to, ports: [...m.ports].sort() }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))

  // 통로 — 출발 상자 오른쪽 통로. 인터넷은 인터넷과 VPC 사이 통로
  // 같은 x 의 통로라도 VPC 가 다르면 다른 통로다 — 화살표는 VPC 를 건너지 않는다(인터넷 통로만 하나)
  const corridorX = (from: string): number => (from === INTERNET ? GEO.internetW : boxByKey.get(from)!.x + boxByKey.get(from)!.w)
  const corridorOf = (from: string): string =>
    from === INTERNET ? INTERNET : `${subnetById.get(boxByKey.get(from)!.subnetId)!.vpcId}|${corridorX(from)}`
  const trunks = new Map<string, string[]>()
  for (const a of list) {
    const ck = corridorOf(a.from)
    const t = trunks.get(ck) ?? []
    if (!t.includes(a.from)) t.push(a.from)
    trunks.set(ck, t)
  }
  // 위 상자의 줄기가 왼쪽(README)
  const topOf = (k: string) => (k === INTERNET ? internet.y : boxByKey.get(k)!.y)
  for (const t of trunks.values()) t.sort((a, b) => topOf(a) - topOf(b) || a.localeCompare(b))

  const arrows: MapArrow[] = []
  const bundles: MapBundle[] = []
  const bandOfBox = (b: MapBox) => vpcBoxes.flatMap((v) => v.bands).find((x) => x.subnetId === b.subnetId)!
  for (const [ck, t] of trunks) {
    const here = list.filter((a) => corridorOf(a.from) === ck)
    const cx = corridorX(here[0]!.from)
    if (t.length >= GEO.bundleMin) {
      // "연결 n" 은 이 통로의 줄기가 지나는 높이의 가운데
      const ys = here.flatMap((a) => [topOf(a.from), boxByKey.get(a.to)!.y + GEO.boxH])
      const mid = (Math.min(...ys) + Math.max(...ys)) / 2
      bundles.push({ corridorX: cx, x: cx + 2, y: mid - 12, w: GEO.corridor - 4, h: 24, edges: here })
      continue
    }
    for (const a of here) {
      const tx = cx + 6 + t.indexOf(a.from) * GEO.trunkStep
      const src = a.from === INTERNET ? internet : boxByKey.get(a.from)!
      const dst = boxByKey.get(a.to)!
      const sy = src.y + src.h / 2
      const dy = dst.y + dst.h / 2
      const enter = dst.x - GEO.corridor + 6 + GEO.trunkStep * 3 // 도착 바로 앞 통로의 오른쪽
      const pts: [number, number][] = [[src.x + src.w, sy], [tx, sy]]
      if (dst.x - GEO.corridor <= cx && dst.x > cx) {
        // 도착이 바로 다음 열 — 줄기를 따라 도착 높이까지 내려가 곧게
        pts.push([tx, dy], [dst.x, dy])
      } else {
        // 도착 띠 바로 위 틈을 따라 가로로 간 뒤 도착 바로 앞 통로에서 내려감
        const gapY = bandOfBox(dst).y - GEO.bandGap / 2
        pts.push([tx, gapY], [enter, gapY], [enter, dy], [dst.x, dy])
      }
      arrows.push({ from: a.from, to: a.to, ports: a.ports, points: pts })
    }
  }

  // 피어링 — VPC 상자 사이 세로선(둘 다 보일 때만)
  const peers: MapPeer[] = []
  for (const p of map.peerings) {
    const a = vpcBoxes.find((v) => v.id === p.a)
    const b = vpcBoxes.find((v) => v.id === p.b)
    if (!a || !b) continue
    const [top, bottom] = a.y < b.y ? [a, b] : [b, a]
    peers.push({ a: top.id, b: bottom.id, x: left + vpcW / 2, y1: top.y + top.h, y2: bottom.y })
  }

  return {
    width, height, internet, vpcs: vpcBoxes, boxes, arrows, bundles, peers,
    hiddenVpcs: vpcs.length - shown.length,
    counts: {
      vpcs: map.vpcs.length, subnets: map.subnets.length, servers: map.servers.length, lbs: map.lbs.length, dbs: map.dbs.length,
      missing: nodes.filter((n) => !ledger.has(n.id)).length,
    },
  }
}
