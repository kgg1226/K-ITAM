// 네트워크 구성도 그리기(03-flows 48)의 순수 규칙 — 장비 종류 · 기본 배치 · 연결선 경로 · 받은 그림의 확인. 라이브러리 · 화면 · DB 를 쓰지 않는다.
// 그림은 `network_map_version.drawing`(jsonb)에 이 형식 그대로 들어간다. 같은 버전의 파일(PNG)은 이 값으로 그린 것이다.

export const DRAW_KINDS = ['internet', 'cloud', 'firewall', 'router', 'switch', 'ap', 'server', 'storage', 'pc', 'printer'] as const
export type DrawKind = (typeof DRAW_KINDS)[number]

/** 장비 하나 — `assetId` 가 있으면 K-ITAM 자산과 연결된 것 */
export type DrawNode = { id: string; kind: DrawKind; x: number; y: number; name: string; sub: string; assetId: string | null }
/** 구역(사무실망 · 서버망 등) — 장비 뒤에 까는 이름 붙은 상자 */
export type DrawZone = { id: string; x: number; y: number; w: number; h: number; name: string }
/** 연결선 — 방향 없음 */
export type DrawLink = { id: string; from: string; to: string }
export type Drawing = { nodes: DrawNode[]; zones: DrawZone[]; links: DrawLink[] }

export const NODE_W = 168
/** 클라우드 탭의 상자와 같은 높이(디자인 2026-12-29, cloud-map-1223) */
export const NODE_H = 48
export const GRID = 8
export const ZONE_MIN_W = 120
export const ZONE_MIN_H = 88
/** 그림 한 장의 상한 — 손으로 그리는 구성도의 크기. 넘으면 저장하지 않는다 */
export const DRAW_LIMIT = { nodes: 200, zones: 40, links: 400, name: 60, size: 6000 } as const

export const EMPTY_DRAWING: Drawing = { nodes: [], zones: [], links: [] }

export const snap = (v: number) => Math.max(0, Math.round(v / GRID) * GRID)

/** 자산 이름 · 모델로 장비 종류를 정한다 — 맞는 말이 없으면 서버 */
export function kindOfAsset(text: string): DrawKind {
  const t = text.toLowerCase()
  if (/방화벽|firewall|utm|fortigate/.test(t)) return 'firewall'
  if (/무선|공유기|access point|wi-?fi|\bap\b/.test(t)) return 'ap'
  if (/라우터|router/.test(t)) return 'router'
  if (/스위치|switch|허브/.test(t)) return 'switch'
  if (/nas|스토리지|storage|파일 서버|백업/.test(t)) return 'storage'
  if (/프린터|복합기|printer/.test(t)) return 'printer'
  return 'server'
}

type Pt = [number, number]

/** 두 장비를 잇는 꺾은선 — 사이에 가로 틈이 있으면 옆면끼리, 위아래로 겹쳐 서 있으면 위아래 면끼리. 선은 가로 · 세로만 */
export function linkPath(a: Pick<DrawNode, 'x' | 'y'>, b: Pick<DrawNode, 'x' | 'y'>): Pt[] {
  const ca: Pt = [a.x + NODE_W / 2, a.y + NODE_H / 2]
  const cb: Pt = [b.x + NODE_W / 2, b.y + NODE_H / 2]
  const gapX = Math.abs(ca[0] - cb[0]) - NODE_W
  if (gapX >= GRID * 2) {
    const s = cb[0] >= ca[0] ? 1 : -1
    const x1 = ca[0] + (s * NODE_W) / 2
    const x2 = cb[0] - (s * NODE_W) / 2
    if (ca[1] === cb[1]) return [[x1, ca[1]], [x2, cb[1]]]
    const mid = (x1 + x2) / 2
    return [[x1, ca[1]], [mid, ca[1]], [mid, cb[1]], [x2, cb[1]]]
  }
  const s = cb[1] >= ca[1] ? 1 : -1
  const y1 = ca[1] + (s * NODE_H) / 2
  const y2 = cb[1] - (s * NODE_H) / 2
  if (ca[0] === cb[0]) return [[ca[0], y1], [cb[0], y2]]
  const mid = (y1 + y2) / 2
  return [[ca[0], y1], [ca[0], mid], [cb[0], mid], [cb[0], y2]]
}

/** 그림이 차지하는 넓이(왼쪽 위 0,0 기준) */
export function extentOf(d: Drawing): { w: number; h: number } {
  let w = 0
  let h = 0
  for (const n of d.nodes) { w = Math.max(w, n.x + NODE_W); h = Math.max(h, n.y + NODE_H) }
  for (const z of d.zones) { w = Math.max(w, z.x + z.w); h = Math.max(h, z.y + z.h) }
  return { w, h }
}

/** 구역 안의 장비 — 장비 가운데가 구역에 들어 있는 것. 구역을 옮기면 함께 옮긴다 */
export const nodesInZone = (d: Drawing, z: DrawZone) =>
  d.nodes.filter((n) => {
    const x = n.x + NODE_W / 2
    const y = n.y + NODE_H / 2
    return x >= z.x && x <= z.x + z.w && y >= z.y && y <= z.y + z.h
  })

/** 새 장비를 둘 빈 자리 — 원하는 자리부터 아래로, 겹치면 다음 열로 */
export function freeSpot(d: Drawing, want: { x: number; y: number }): { x: number; y: number } {
  const hit = (x: number, y: number) => d.nodes.some((n) => Math.abs(n.x - x) < NODE_W + GRID && Math.abs(n.y - y) < NODE_H + GRID)
  for (let col = 0; col < 12; col++) {
    for (let row = 0; row < 8; row++) {
      const x = snap(want.x + col * (NODE_W + 24))
      const y = snap(want.y + row * (NODE_H + 20))
      if (!hit(x, y)) return { x, y }
    }
  }
  return { x: snap(want.x), y: snap(want.y) }
}

/** 그리기 왼쪽 목록의 자산 한 줄 */
export type DrawAsset = { id: string; assetNo: string; name: string; kind: DrawKind; disposed: boolean }

export type TemplateKey = 'office' | 'server' | 'cloud'
type TemplateNames = { node: Record<DrawKind, string>; zone: { office: string; server: string } }

/**
 * 기본 배치 — 인터넷 → 방화벽 → 스위치 → 사무실망(무선 · PC · 프린터) · 서버망. 등록된 자산 중 같은 종류가 있으면 그 자산의 이름 · 번호로
 * 채운다(이름을 다시 적지 않게). 서버망의 서버 · 저장 장치는 자산이 여럿이면 차례로 모두 넣는다.
 */
export function templateOf(key: TemplateKey, assets: readonly DrawAsset[], names: TemplateNames, id: () => string): Drawing {
  const left = assets.filter((a) => !a.disposed)
  const take = (kind: DrawKind) => {
    const i = left.findIndex((a) => a.kind === kind)
    return i < 0 ? null : left.splice(i, 1)[0]!
  }
  const node = (kind: DrawKind, x: number, y: number, a: DrawAsset | null = take(kind)): DrawNode =>
    ({ id: id(), kind, x, y, name: a?.name ?? names.node[kind], sub: a?.assetNo ?? '', assetId: a?.id ?? null })
  const link = (a: DrawNode, b: DrawNode): DrawLink => ({ id: id(), from: a.id, to: b.id })

  // 1280px 화면의 그림 칸(790px)에 가로로 다 들어오는 자리
  const net = node('internet', 8, 200, null)
  const fw = node('firewall', 200, 200)
  const sw = node('switch', 392, 200)
  const ap = node('ap', 592, 72)
  const pc = node('pc', 592, 136, null)
  const pr = node('printer', 592, 200)
  const d: Drawing = {
    nodes: [net, fw, sw, ap, pc, pr],
    zones: [{ id: id(), x: 584, y: 32, w: 184, h: 232, name: names.zone.office }],
    links: [link(net, fw), link(fw, sw), link(sw, ap), link(sw, pc), link(sw, pr)],
  }
  if (key === 'server' || key === 'cloud') {
    const servers: DrawNode[] = []
    const y0 = 320
    const found = left.filter((a) => a.kind === 'server' || a.kind === 'storage').slice(0, 6)
    found.forEach((a, i) => servers.push(node(a.kind, 592, y0 + i * 64, a)))
    if (servers.length === 0) servers.push(node('server', 592, y0, null), node('storage', 592, y0 + 64, null))
    d.nodes.push(...servers)
    d.zones.push({ id: id(), x: 584, y: 280, w: 184, h: 40 + servers.length * 64, name: names.zone.server })
    d.links.push(...servers.map((s) => link(sw, s)))
  }
  if (key === 'cloud') {
    const c = node('cloud', 8, 72, null)
    d.nodes.push(c)
    d.links.push(link(net, c))
  }
  return d
}

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isId = (v: unknown): v is string => typeof v === 'string' && /^[A-Za-z0-9_-]{1,40}$/.test(v)
const isUuid = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v)
const isPos = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= DRAW_LIMIT.size
const isName = (v: unknown): v is string => typeof v === 'string' && v.length <= DRAW_LIMIT.name

/** 받은 그림 확인 — 아는 칸만 골라 새로 만든다(모르는 칸은 버린다). 형식 · 상한 · 끊어진 연결이 하나라도 있으면 null */
export function parseDrawing(raw: unknown): Drawing | null {
  if (!isObj(raw) || !Array.isArray(raw.nodes) || !Array.isArray(raw.zones) || !Array.isArray(raw.links)) return null
  if (raw.nodes.length === 0 || raw.nodes.length > DRAW_LIMIT.nodes || raw.zones.length > DRAW_LIMIT.zones || raw.links.length > DRAW_LIMIT.links) return null
  const out: Drawing = { nodes: [], zones: [], links: [] }
  const ids = new Set<string>()
  for (const n of raw.nodes as unknown[]) {
    if (!isObj(n) || !isId(n.id) || ids.has(n.id) || !DRAW_KINDS.includes(n.kind as DrawKind)) return null
    if (!isPos(n.x) || !isPos(n.y) || !isName(n.name) || !isName(n.sub) || !(n.assetId === null || isUuid(n.assetId))) return null
    ids.add(n.id)
    out.nodes.push({ id: n.id, kind: n.kind as DrawKind, x: n.x, y: n.y, name: n.name, sub: n.sub, assetId: n.assetId })
  }
  for (const z of raw.zones as unknown[]) {
    if (!isObj(z) || !isId(z.id) || !isPos(z.x) || !isPos(z.y) || !isPos(z.w) || !isPos(z.h) || !isName(z.name)) return null
    out.zones.push({ id: z.id, x: z.x, y: z.y, w: z.w, h: z.h, name: z.name })
  }
  for (const l of raw.links as unknown[]) {
    if (!isObj(l) || !isId(l.id) || !isId(l.from) || !isId(l.to) || l.from === l.to || !ids.has(l.from) || !ids.has(l.to)) return null
    out.links.push({ id: l.id, from: l.from, to: l.to })
  }
  return out
}
