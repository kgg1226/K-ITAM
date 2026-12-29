// 네트워크 구성도 그리기의 순수 규칙(03-flows 48, 리뷰 R-325)
import { describe, expect, it } from 'vitest'
import {
  DRAW_KINDS, DRAW_LIMIT, NODE_H, NODE_W, extentOf, freeSpot, kindOfAsset, linkPath, nodesInZone, parseDrawing, templateOf,
  type DrawAsset, type DrawKind, type Drawing,
} from '../drawing'

const names = {
  node: Object.fromEntries(DRAW_KINDS.map((k) => [k, k])) as Record<DrawKind, string>,
  zone: { office: '사무실망', server: '서버망' },
}
const ids = () => { let i = 0; return () => `n${i++}` }
const asset = (n: number, name: string, disposed = false): DrawAsset =>
  ({ id: `00000000-0000-4000-8000-00000000000${n}`, assetNo: `SVR-${n}`, name, kind: kindOfAsset(name), disposed })
const node = (id: string, x: number, y: number) => ({ id, kind: 'server' as const, x, y, name: id, sub: '', assetId: null })

describe('자산 이름으로 장비 종류를 정한다', () => {
  it.each([
    ['사무실 방화벽', 'firewall'], ['FortiGate 60F', 'firewall'], ['코어 스위치', 'switch'], ['3층 무선 AP', 'ap'], ['본사 라우터', 'router'],
    ['사내 파일 서버', 'storage'], ['NAS-01', 'storage'], ['복합기', 'printer'], ['인증 서버', 'server'], ['Laptop', 'server'],
  ])('%s → %s', (name, kind) => expect(kindOfAsset(name)).toBe(kind))
})

describe('기본 배치', () => {
  it('등록된 자산이 있으면 같은 종류의 장비를 그 자산으로 채우고, 폐기된 자산은 쓰지 않는다', () => {
    const d = templateOf('server', [asset(1, '옛 방화벽', true), asset(2, '사무실 방화벽'), asset(3, '파일 서버'), asset(4, '인증 서버')], names, ids())
    expect(d.nodes.find((n) => n.kind === 'firewall')).toMatchObject({ name: '사무실 방화벽', sub: 'SVR-2', assetId: asset(2, '').id })
    expect(d.nodes.filter((n) => n.assetId).map((n) => n.name)).toEqual(['사무실 방화벽', '파일 서버', '인증 서버'])
    expect(d.zones.map((z) => z.name)).toEqual(['사무실망', '서버망'])
    // 서버망 구역 안에 서버 둘이 모두 들어 있다
    expect(nodesInZone(d, d.zones[1]!).map((n) => n.name)).toEqual(['파일 서버', '인증 서버'])
  })

  it('등록된 자산이 없어도 기본 장비로 그려지고, 세 배치 모두 저장할 수 있는 값이며 1280px 화면의 그림 칸 안에 들어온다', () => {
    for (const key of ['office', 'server', 'cloud'] as const) {
      const d = templateOf(key, [], names, ids())
      expect(parseDrawing(d)).toEqual(d)
      expect(extentOf(d).w).toBeLessThanOrEqual(774)
      for (const [i, a] of d.nodes.entries()) {
        for (const b of d.nodes.slice(i + 1)) expect(Math.abs(a.x - b.x) < NODE_W && Math.abs(a.y - b.y) < NODE_H, `${key} ${a.name} · ${b.name} 겹침`).toBe(false)
      }
    }
  })
})

describe('연결선 · 자리', () => {
  it('선은 가로 · 세로로만 꺾이고 두 장비의 가장자리에서 시작해 끝난다', () => {
    for (const [a, b] of [[[0, 0], [400, 0]], [[0, 0], [400, 200]], [[0, 0], [40, 300]], [[400, 300], [0, 0]]] as const) {
      const p = linkPath({ x: a[0], y: a[1] }, { x: b[0], y: b[1] })
      for (let i = 1; i < p.length; i++) expect(p[i]![0] === p[i - 1]![0] || p[i]![1] === p[i - 1]![1]).toBe(true)
      const edge = (pt: readonly number[], n: readonly number[]) =>
        pt[0] === n[0]! || pt[0] === n[0]! + NODE_W || pt[1] === n[1]! || pt[1] === n[1]! + NODE_H
      expect(edge(p[0]!, a) && edge(p.at(-1)!, b)).toBe(true)
    }
  })

  it('새 장비는 이미 있는 장비와 겹치지 않는 자리에 놓인다', () => {
    const d: Drawing = { nodes: [], zones: [], links: [] }
    for (let i = 0; i < 12; i++) d.nodes.push(node(`n${i}`, ...(Object.values(freeSpot(d, { x: 24, y: 24 })) as [number, number])))
    expect(new Set(d.nodes.map((n) => `${n.x},${n.y}`)).size).toBe(12)
  })
})

describe('받은 그림 확인', () => {
  const ok: Drawing = { nodes: [node('a', 0, 0), node('b', 200, 0)], zones: [], links: [{ id: 'l', from: 'a', to: 'b' }] }

  it('아는 칸만 남긴다', () => {
    expect(parseDrawing({ ...ok, extra: 1, nodes: [{ ...ok.nodes[0], html: '<b>' }, ok.nodes[1]] })).toEqual(ok)
  })

  it.each<[string, unknown]>([
    ['빈 그림', { nodes: [], zones: [], links: [] }],
    ['글자', 'x'],
    ['없는 종류', { ...ok, nodes: [{ ...ok.nodes[0], kind: 'x' }, ok.nodes[1]] }],
    ['겹친 id', { ...ok, nodes: [ok.nodes[0], { ...ok.nodes[1], id: 'a' }] }],
    ['없는 장비로 가는 연결', { ...ok, links: [{ id: 'l', from: 'a', to: 'z' }] }],
    ['범위 밖 자리', { ...ok, nodes: [{ ...ok.nodes[0], x: -1 }, ok.nodes[1]] }],
    ['자산 id 형식', { ...ok, nodes: [{ ...ok.nodes[0], assetId: '1' }, ok.nodes[1]] }],
    ['긴 이름', { ...ok, nodes: [{ ...ok.nodes[0], name: 'a'.repeat(DRAW_LIMIT.name + 1) }, ok.nodes[1]] }],
    ['상한을 넘는 장비', { ...ok, nodes: Array.from({ length: DRAW_LIMIT.nodes + 1 }, (_, i) => node(`n${i}`, 0, 0)), links: [] }],
  ])('%s 은 거절한다', (_, raw) => expect(parseDrawing(raw)).toBeNull())
})
