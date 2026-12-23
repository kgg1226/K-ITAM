import { describe, expect, it } from 'vitest'
import { GEO, bundleName, layoutCloudMap, nameRange } from './map-layout'
import { INTERNET, mapEdges, type CloudMapData, type MapServer } from './map'

// 지어낸 예시 — 기준 그림 README 의 "자원이 많은 경우"(VPC 2 · 서브넷 6 · 서버 20 · 로드 밸런서 2 · DB 2)
const hex = (n: number) => n.toString(16).padStart(4, '0')
const I = (n: number) => `i-${hex(n)}`
const srv = (n: number, name: string, subnetId: string, groupIds: string[], ip: string, publicIp = false): MapServer =>
  ({ id: `i-${hex(n)}`, name, vpcId: subnetId.startsWith('subnet-b') ? 'vpc-b' : 'vpc-a', subnetId, privateIp: ip, publicIp, groupIds })
function bigMap(): CloudMapData {
  const servers: MapServer[] = [
    srv(1, '배스천', 'subnet-a1', ['sg-ba5'], '10.0.1.10', true),
    ...[1, 2, 3, 4, 5, 6].map((i) => srv(10 + i, `웹 서버 0${i}`, i <= 3 ? 'subnet-a11' : 'subnet-a13', ['sg-eb'], `10.0.${i <= 3 ? 11 : 13}.${10 + i}`)),
    ...[1, 2, 3, 4, 5, 6, 7, 8].map((i) => srv(30 + i, `업무 ${i}`, 'subnet-a21', ['sg-a99'], `10.0.21.${i}`)),
    srv(50, '외부 노출', 'subnet-a11', ['sg-eb'], '10.0.11.50'),
    srv(60, '배치 1', 'subnet-b1', ['sg-ba7'], '10.1.1.5'),
    srv(61, '배치 2', 'subnet-b1', ['sg-ba7'], '10.1.1.6'),
    srv(62, '배치 3', 'subnet-b1', ['sg-ba7'], '10.1.1.7'),
    srv(63, '배치 4', 'subnet-b1', ['sg-ba7'], '10.1.1.8'),
  ]
  return {
    v: 1,
    vpcs: [{ id: 'vpc-a', region: 'ap-northeast-2', cidr: '10.0.0.0/16', name: '운영 VPC' }, { id: 'vpc-b', region: 'ap-northeast-2', cidr: '10.1.0.0/16', name: '배치 VPC' }],
    subnets: [
      { id: 'subnet-a1', vpcId: 'vpc-a', cidr: '10.0.1.0/24', az: 'ap-northeast-2a', name: null, public: true },
      { id: 'subnet-a3', vpcId: 'vpc-a', cidr: '10.0.3.0/24', az: 'ap-northeast-2c', name: null, public: true },
      { id: 'subnet-a11', vpcId: 'vpc-a', cidr: '10.0.11.0/24', az: 'ap-northeast-2a', name: null, public: false },
      { id: 'subnet-a13', vpcId: 'vpc-a', cidr: '10.0.13.0/24', az: 'ap-northeast-2c', name: null, public: false },
      { id: 'subnet-a21', vpcId: 'vpc-a', cidr: '10.0.21.0/24', az: 'ap-northeast-2a', name: null, public: false },
      { id: 'subnet-b1', vpcId: 'vpc-b', cidr: '10.1.1.0/24', az: 'ap-northeast-2a', name: null, public: false },
    ],
    servers,
    lbs: [
      { id: 'alb1', name: 'web-alb', internet: true, vpcId: 'vpc-a', subnetIds: ['subnet-a3', 'subnet-a1'], groupIds: ['sg-a1b'], targetIds: servers.filter((s) => s.name?.startsWith('웹')).map((s) => s.id) },
      { id: 'nlb1', name: 'inner-nlb', internet: false, vpcId: 'vpc-a', subnetIds: ['subnet-a11'], groupIds: [], targetIds: [] },
    ],
    dbs: [
      { id: 'db1', name: 'ledger-db', publicAccess: false, vpcId: 'vpc-a', subnetIds: ['subnet-a21', 'subnet-a13'], groupIds: ['sg-db'] },
      { id: 'db2', name: 'batch-db', publicAccess: false, vpcId: 'vpc-b', subnetIds: ['subnet-b1'], groupIds: ['sg-db2'] },
    ],
    groups: [
      { id: 'sg-a1b', vpcId: 'vpc-a', name: null, rules: [{ sg: null, cidr: '0.0.0.0/0', port: '443' }] },
      { id: 'sg-ba5', vpcId: 'vpc-a', name: null, rules: [{ sg: null, cidr: '0.0.0.0/0', port: '22' }] },
      { id: 'sg-eb', vpcId: 'vpc-a', name: null, rules: [{ sg: 'sg-a1b', cidr: null, port: '8080' }, { sg: 'sg-ba5', cidr: null, port: '22' }] },
      { id: 'sg-a99', vpcId: 'vpc-a', name: null, rules: [{ sg: 'sg-eb', cidr: null, port: '9000' }] },
      { id: 'sg-db', vpcId: 'vpc-a', name: null, rules: [{ sg: 'sg-a99', cidr: null, port: '5432' }] },
      { id: 'sg-ba7', vpcId: 'vpc-b', name: null, rules: [] },
      { id: 'sg-db2', vpcId: 'vpc-b', name: null, rules: [{ sg: 'sg-ba7', cidr: null, port: '5432' }] },
    ],
    gateways: [{ id: 'igw-a', vpcId: 'vpc-a', kind: 'IGW', subnetId: null }],
    peerings: [{ id: 'pcx-1', a: 'vpc-a', b: 'vpc-b' }],
  }
}
const all = (m: CloudMapData) => new Map([...m.servers, ...m.lbs, ...m.dbs].map((x) => [x.id, `asset-${x.id}`]))

describe('클라우드 구성도 배치(README v1.0)', () => {
  const map = bigMap()
  const ledger = all(map)
  ledger.delete(I(32)) // 업무 2 — 원장 없음
  const lay = layoutCloudMap({ map, ledger, exposed: new Set([I(32), I(50)]), width: 1280 - 232 - 48 })

  it('머리 줄 건수와 상자 속 자원 수는 묶기 전과 같다(13-350 ④ 가)', () => {
    expect(lay.counts).toEqual({ vpcs: 2, subnets: 6, servers: 20, lbs: 2, dbs: 2, missing: 1 })
    const ids = lay.boxes.flatMap((b) => b.ids).sort()
    expect(ids).toEqual([...map.servers, ...map.lbs, ...map.dbs].map((x) => x.id).sort())
  })

  it('열 — 인터넷에서 걸음 수, DB 는 마지막, 닿지 않으면 서브넷 종류', () => {
    const col = (id: string) => lay.boxes.find((b) => b.ids.includes(id))!.col
    expect(col('alb1')).toBe(1)
    expect(col(I(1))).toBe(1)
    expect(col(I(11))).toBe(2)
    expect(col(I(31))).toBe(3)
    expect(col('db1')).toBe(4)
    expect(col('nlb1')).toBe(2) // 화살표 없음 · 비공개
  })

  it('묶음 — 같은 서브넷 · 보안 그룹 · 화살표 3대 이상. 외부 공개 · 원장 없음은 따로', () => {
    const g = lay.boxes.filter((b) => b.group)
    const web = g.find((b) => b.ids.includes(I(11)))!
    expect(web.ids).toEqual([I(11), I(12), I(13)])
    expect(web.name).toBe('웹 서버 01~03')
    expect(lay.boxes.find((b) => b.ids.includes(I(32)))!.ids).toEqual([I(32)]) // 원장 없음
    expect(lay.boxes.find((b) => b.ids.includes(I(32)))!.missing).toBe(true)
    expect(lay.boxes.find((b) => b.ids.includes(I(50)))!.ids).toEqual([I(50)]) // 외부 공개
  })

  it('화살표 — 그림의 화살표 끝은 모두 응답에서 계산한 화살표로 설명된다', () => {
    const edges = mapEdges(map)
    const box = (k: string) => lay.boxes.find((b) => b.key === k)!
    for (const a of [...lay.arrows, ...lay.bundles.flatMap((b) => b.edges)]) {
      const froms = a.from === INTERNET ? [INTERNET] : box(a.from).ids
      const tos = box(a.to).ids
      expect(edges.some((e) => froms.includes(e.from) && tos.includes(e.to)), `${a.from}>${a.to}`).toBe(true)
    }
    // 반대로 응답의 화살표는 모두 그림(또는 묶음 화살표) 안에 있다 — 같은 상자 안끼리만 빠진다
    const keyOf = (id: string) => (id === INTERNET ? INTERNET : lay.boxes.find((b) => b.ids.includes(id))!.key)
    const drawn = new Set([...lay.arrows, ...lay.bundles.flatMap((b) => b.edges)].map((a) => `${a.from}>${a.to}`))
    for (const e of edges) {
      if (keyOf(e.from) === keyOf(e.to)) continue
      expect(drawn.has(`${keyOf(e.from)}>${keyOf(e.to)}`), `${e.from}>${e.to}`).toBe(true)
    }
  })

  it('화살표는 가로 · 세로 선만이고 상자 위를 지나지 않는다', () => {
    for (const a of lay.arrows) {
      for (let i = 1; i < a.points.length; i++) {
        const [x1, y1] = a.points[i - 1]!
        const [x2, y2] = a.points[i]!
        expect(x1 === x2 || y1 === y2).toBe(true)
        for (const b of lay.boxes) {
          if (b.key === a.from || b.key === a.to) continue
          const inside = (x: number, y: number) => x > b.x && x < b.x + b.w && y > b.y && y < b.y + b.h
          const mid: [number, number] = [(x1 + x2) / 2, (y1 + y2) / 2]
          expect(inside(...mid), `${a.from}>${a.to} 가 ${b.key} 위`).toBe(false)
        }
      }
    }
  })

  it('한 칸 상자 셋 넘으면 "외 n개"', () => {
    const m = bigMap()
    m.servers = m.servers.map((s) => (s.groupIds[0] === 'sg-a99' ? { ...s, groupIds: [`sg-${s.id.slice(2)}`] } : s))
    const l = layoutCloudMap({ map: m, ledger: all(m), exposed: new Set(), width: 1000 })
    const more = l.boxes.find((b) => b.more)!
    expect(more.ids.length).toBe(8 - GEO.cellMax)
    expect(l.boxes.filter((b) => b.subnetId === 'subnet-a21' && b.col === more.col)).toHaveLength(GEO.cellMax + 1)
  })

  it('VPC 다섯 넘으면 접는다', () => {
    const m = bigMap()
    for (let i = 0; i < 5; i++) m.vpcs.push({ id: `vpc-${i}`, region: 'x', cidr: null, name: `빈 VPC ${i}` })
    expect(layoutCloudMap({ map: m, ledger: all(m), exposed: new Set(), width: 1000 }).hiddenVpcs).toBe(2)
    expect(layoutCloudMap({ map: m, ledger: all(m), exposed: new Set(), width: 1000, allVpcs: true }).hiddenVpcs).toBe(0)
  })

  it('폭이 좁으면 열은 최소 폭(가로 스크롤), 넓으면 열만 넓어진다', () => {
    expect(layoutCloudMap({ map, ledger, exposed: new Set(), width: 300 }).width).toBe(GEO.internetW + GEO.corridor + 4 * GEO.minCol + 3 * GEO.corridor + 2 * GEO.vpcPad)
    const a = layoutCloudMap({ map, ledger, exposed: new Set(), width: 1000 })
    const b = layoutCloudMap({ map, ledger, exposed: new Set(), width: 1160 })
    expect(b.boxes[0]!.w).toBeGreaterThan(a.boxes[0]!.w)
    expect(b.boxes.map((x) => [x.key, x.col])).toEqual(a.boxes.map((x) => [x.key, x.col]))
  })

  it('통로는 VPC 마다 따로 센다 — 다른 VPC 의 같은 열 상자가 "연결 n" 을 만들지 않는다', () => {
    // bigMap: 운영 VPC 2열 통로의 줄기는 셋(웹 01~03 · 외부 노출 · 웹 04~06), 배치 VPC 의 배치 묶음은 다른 통로
    expect(lay.bundles).toEqual([])
    const batchDb = lay.boxes.find((b) => b.ids.includes('db2'))!
    expect(lay.arrows.some((a) => a.to === batchDb.key)).toBe(true)
  })

  it('이름 범위', () => {
    expect(nameRange(['웹 서버 01', '웹 서버 03', '웹 서버 02'])).toBe('웹 서버 01~03')
    // 빠진 번호가 있으면 범위로 적지 않는다(대수와 맞지 않음)
    expect(nameRange(['웹 서버 01', '웹 서버 06', '웹 서버 03'])).toBeNull()
    expect(nameRange(['웹 01', 'db 02'])).toBeNull()
    expect(nameRange(['a'])).toBeNull()
  })

  it('묶음 이름(13-352 ②) — 이어지는 번호 · 이어지지 않는 번호 · 공통 앞부분 없음 · 끝 공백과 - _ 정리', () => {
    expect(bundleName(['웹 서버 02', '웹 서버 01', '웹 서버 03'])).toBe('웹 서버 01~03')
    expect(bundleName(['업무 서버 1', '업무 서버 3', '업무 서버 4'])).toBe('업무 서버')
    // 숫자 중간에서 잘리면 끝 숫자도 지운다
    expect(bundleName(['웹 서버 01', '웹 서버 06', '웹 서버 03'])).toBe('웹 서버')
    expect(bundleName(['batch-01', 'batch-07', 'batch-12'])).toBe('batch')
    expect(bundleName(['job_a', 'job_c', 'job_x'])).toBe('job')
    expect(bundleName(['web', 'api', 'db'])).toBeNull()
    expect(bundleName(['- a', '- b'])).toBeNull()
    expect(bundleName(['a'])).toBeNull()
  })
})
