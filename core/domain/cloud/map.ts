// 클라우드 네트워크 구성도의 순수 부분(03-flows 43 · 03-decisions 13-350 · 리뷰 R-294). **DB · 네트워크를 import 하지 않는다**(절대 규칙 5).
//
// AWS Query API 응답(XML)을 그리는 데 쓰는 칸만 골라 `CloudMapData` 로 모으고, 보안 그룹 규칙에서 화살표(허용된 접속 방향)를 계산한다.
// 이름은 태그 `Name` 하나만 담는다 — 다른 태그 · 응답 본문은 담지 않는다(02-data-model `cloud_map`).

import { CloudParseError, resourceIdOf } from './parse'
import { portOf } from './exposure'
import { child, children, parseXml, textAt, type XmlNode } from './xml'

// ── 모양 ───────────────────────────────────────────────────────

export type MapVpc = { id: string; region: string; cidr: string | null; name: string | null }
export type MapSubnet = { id: string; vpcId: string; cidr: string | null; az: string | null; name: string | null; public: boolean }
export type MapServer = {
  id: string; name: string | null; vpcId: string | null; subnetId: string | null; privateIp: string | null; publicIp: boolean; groupIds: string[]
}
export type MapLb = { id: string; name: string | null; internet: boolean; vpcId: string | null; subnetIds: string[]; groupIds: string[]; targetIds: string[] }
export type MapDb = { id: string; name: string | null; publicAccess: boolean; vpcId: string | null; subnetIds: string[]; groupIds: string[] }
/** 인바운드 규칙 하나 — 출발은 보안 그룹 또는 주소 대역. 포트가 없는 규칙(ICMP)은 null */
export type MapRule = { sg: string | null; cidr: string | null; port: string | null }
export type MapGroup = { id: string; vpcId: string | null; name: string | null; rules: MapRule[] }
export type MapGateway = { id: string; vpcId: string; kind: 'IGW' | 'NAT'; subnetId: string | null }
export type MapPeering = { id: string; a: string; b: string }

export type CloudMapData = {
  v: 1
  vpcs: MapVpc[]
  subnets: MapSubnet[]
  servers: MapServer[]
  lbs: MapLb[]
  dbs: MapDb[]
  groups: MapGroup[]
  gateways: MapGateway[]
  peerings: MapPeering[]
}

export const UNPLACED_REASONS = ['UNSUPPORTED', 'NO_PLACE', 'DENIED'] as const
export type UnplacedReason = (typeof UNPLACED_REASONS)[number]
export type Unplaced = { id: string; type: string; reason: UnplacedReason }

/** 그리지 않는 종류(03-flows 43 "넣지 못한 자원" `UNSUPPORTED`) — 그날 자원 목록(`cloud_resource.resourceType`)의 종류 */
export const UNSUPPORTED_TYPES = [
  'ec2:vpc-endpoint', 'ec2:transit-gateway', 'ec2:vpn-gateway', 'rds:cluster',
  'elasticloadbalancing:loadbalancer', 'lambda:function',
] as const

/** 그리는 종류마다 자원 목록의 종류 — 권한이 없을 때(`DENIED`) 그 종류인 자원을 넣지 못한 자원으로 */
export const DRAWN_TYPES = {
  LB: ['elasticloadbalancing:loadbalancer/app', 'elasticloadbalancing:loadbalancer/net', 'elasticloadbalancing:loadbalancer/gwy'],
  DB: ['rds:db'],
} as const

// ── 읽기 ───────────────────────────────────────────────────────

const VPC_ID = /^vpc-[0-9a-f]{1,32}$/
const SUBNET_ID = /^subnet-[0-9a-f]{1,32}$/
const INSTANCE_ID = /^i-[0-9a-f]{1,32}$/
const GROUP_ID = /^sg-[0-9a-f]{1,32}$/
const IGW_ID = /^igw-[0-9a-f]{1,32}$/
const NAT_ID = /^nat-[0-9a-f]{1,32}$/
const PCX_ID = /^pcx-[0-9a-f]{1,32}$/
const AZ = /^[a-z]{2}(-[a-z]+)+-\d[a-z]$/
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const CIDR4 = /^(\d{1,3}\.){3}\d{1,3}\/\d{1,2}$/
const CIDR6 = /^[0-9a-fA-F:]+\/\d{1,3}$/
const NAME_MAX = 120

export const OPEN_V4 = '0.0.0.0/0'
export const OPEN_V6 = '::/0'

const ipv4 = (v: string | null): string | null => {
  const m = v ? IPV4.exec(v) : null
  return m && m.slice(1).every((x) => Number(x) <= 255) ? v : null
}
const cidr = (v: string | null): string | null => (v && (CIDR4.test(v) || CIDR6.test(v)) && v.length <= 64 ? v : null)
const ok = (re: RegExp) => (v: string | null): string | null => (v && re.test(v) ? v : null)

/** 이름 태그 `Name` — 제어 문자를 지우고 120자 */
function nameTag(n: XmlNode | undefined, setName = 'tagSet', itemName = 'item', key = 'key', value = 'value'): string | null {
  for (const t of children(child(n, setName), itemName)) {
    if (textAt(t, key) !== 'Name') continue
    const v = (textAt(t, value) ?? '').replace(/[\u0000-\u001f\u007f]/g, '').trim()
    return v ? v.slice(0, NAME_MAX) : null
  }
  return null
}

function doc(text: string): XmlNode {
  const root = parseXml(text)
  if ((root.name.split(':').pop() ?? '') === 'Response' && child(root, 'Errors')) throw new CloudParseError()
  return root
}
const nextOf = (v: string | null): string | null => (v && v.length <= 4096 ? v : null)

type Page<T> = { items: T[]; bad: number; next: string | null }

export function parseVpcsPage(text: string, region: string): Page<MapVpc> {
  const root = doc(text)
  const items: MapVpc[] = []
  let bad = 0
  for (const v of children(child(root, 'vpcSet'), 'item')) {
    const id = ok(VPC_ID)(textAt(v, 'vpcId'))
    if (!id) { bad++; continue }
    items.push({ id, region, cidr: cidr(textAt(v, 'cidrBlock')), name: nameTag(v) })
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

export function parseSubnetsPage(text: string): Page<Omit<MapSubnet, 'public'>> {
  const root = doc(text)
  const items: Omit<MapSubnet, 'public'>[] = []
  let bad = 0
  for (const s of children(child(root, 'subnetSet'), 'item')) {
    const id = ok(SUBNET_ID)(textAt(s, 'subnetId'))
    const vpcId = ok(VPC_ID)(textAt(s, 'vpcId'))
    if (!id || !vpcId) { bad++; continue }
    items.push({ id, vpcId, cidr: cidr(textAt(s, 'cidrBlock')), az: ok(AZ)(textAt(s, 'availabilityZone')), name: nameTag(s) })
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

/** 라우팅 표 하나 — 연결된 서브넷 · 기본 표 여부 · 인터넷 게이트웨이로 가는 기본 경로가 있는가 */
export type MapRouteTable = { vpcId: string; main: boolean; subnetIds: string[]; toInternet: boolean }

export function parseRouteTablesPage(text: string): Page<MapRouteTable> {
  const root = doc(text)
  const items: MapRouteTable[] = []
  let bad = 0
  for (const t of children(child(root, 'routeTableSet'), 'item')) {
    const vpcId = ok(VPC_ID)(textAt(t, 'vpcId'))
    if (!vpcId) { bad++; continue }
    let main = false
    const subnetIds: string[] = []
    for (const a of children(child(t, 'associationSet'), 'item')) {
      if (textAt(a, 'main') === 'true') main = true
      const s = ok(SUBNET_ID)(textAt(a, 'subnetId'))
      if (s) subnetIds.push(s)
    }
    const toInternet = children(child(t, 'routeSet'), 'item').some((r) => {
      const dest = textAt(r, 'destinationCidrBlock') ?? textAt(r, 'destinationIpv6CidrBlock')
      return (dest === OPEN_V4 || dest === OPEN_V6) && IGW_ID.test(textAt(r, 'gatewayId') ?? '')
    })
    items.push({ vpcId, main, subnetIds, toInternet })
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

export function parseInternetGatewaysPage(text: string): Page<MapGateway> {
  const root = doc(text)
  const items: MapGateway[] = []
  let bad = 0
  for (const g of children(child(root, 'internetGatewaySet'), 'item')) {
    const id = ok(IGW_ID)(textAt(g, 'internetGatewayId'))
    if (!id) { bad++; continue }
    for (const a of children(child(g, 'attachmentSet'), 'item')) {
      const vpcId = ok(VPC_ID)(textAt(a, 'vpcId'))
      if (vpcId) items.push({ id, vpcId, kind: 'IGW', subnetId: null })
    }
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

export function parseNatGatewaysPage(text: string): Page<MapGateway> {
  const root = doc(text)
  const items: MapGateway[] = []
  let bad = 0
  for (const g of children(child(root, 'natGatewaySet'), 'item')) {
    const id = ok(NAT_ID)(textAt(g, 'natGatewayId'))
    const vpcId = ok(VPC_ID)(textAt(g, 'vpcId'))
    if (!id || !vpcId) { bad++; continue }
    const state = textAt(g, 'state')
    if (state === 'deleted' || state === 'deleting' || state === 'failed') continue
    items.push({ id, vpcId, kind: 'NAT', subnetId: ok(SUBNET_ID)(textAt(g, 'subnetId')) })
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

export function parsePeeringsPage(text: string): Page<MapPeering> {
  const root = doc(text)
  const items: MapPeering[] = []
  let bad = 0
  for (const p of children(child(root, 'vpcPeeringConnectionSet'), 'item')) {
    const id = ok(PCX_ID)(textAt(p, 'vpcPeeringConnectionId'))
    const a = ok(VPC_ID)(textAt(p, 'requesterVpcInfo', 'vpcId'))
    const b = ok(VPC_ID)(textAt(p, 'accepterVpcInfo', 'vpcId'))
    if (!id || !a || !b) { bad++; continue }
    if (textAt(p, 'status', 'code') !== 'active') continue
    items.push({ id, a, b })
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

export function parseMapInstancesPage(text: string): Page<MapServer> {
  const root = doc(text)
  const items: MapServer[] = []
  let bad = 0
  for (const r of children(child(root, 'reservationSet'), 'item')) {
    for (const i of children(child(r, 'instancesSet'), 'item')) {
      const id = ok(INSTANCE_ID)(textAt(i, 'instanceId'))
      if (!id) { bad++; continue }
      const state = textAt(i, 'instanceState', 'name')
      if (state === 'terminated' || state === 'shutting-down') continue
      const groups = new Set<string>()
      let publicIp = !!ipv4(textAt(i, 'ipAddress'))
      for (const g of children(child(i, 'groupSet'), 'item')) {
        const gid = ok(GROUP_ID)(textAt(g, 'groupId'))
        if (gid) groups.add(gid)
      }
      for (const n of children(child(i, 'networkInterfaceSet'), 'item')) {
        if (ipv4(textAt(n, 'association', 'publicIp'))) publicIp = true
        for (const g of children(child(n, 'groupSet'), 'item')) {
          const gid = ok(GROUP_ID)(textAt(g, 'groupId'))
          if (gid) groups.add(gid)
        }
      }
      items.push({
        id, name: nameTag(i), vpcId: ok(VPC_ID)(textAt(i, 'vpcId')), subnetId: ok(SUBNET_ID)(textAt(i, 'subnetId')),
        privateIp: ipv4(textAt(i, 'privateIpAddress')), publicIp, groupIds: [...groups].sort(),
      })
    }
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

export function parseMapGroupsPage(text: string): Page<MapGroup> {
  const root = doc(text)
  const items: MapGroup[] = []
  let bad = 0
  for (const g of children(child(root, 'securityGroupInfo'), 'item')) {
    const id = ok(GROUP_ID)(textAt(g, 'groupId'))
    if (!id) { bad++; continue }
    const rules: MapRule[] = []
    for (const r of children(child(g, 'ipPermissions'), 'item')) {
      const port = portOf(textAt(r, 'ipProtocol') ?? '', textAt(r, 'fromPort'), textAt(r, 'toPort'))
      for (const s of children(child(r, 'groups'), 'item')) {
        const sg = ok(GROUP_ID)(textAt(s, 'groupId'))
        if (sg) rules.push({ sg, cidr: null, port })
      }
      for (const x of children(child(r, 'ipRanges'), 'item')) {
        const c = cidr(textAt(x, 'cidrIp'))
        if (c) rules.push({ sg: null, cidr: c, port })
      }
      for (const x of children(child(r, 'ipv6Ranges'), 'item')) {
        const c = cidr(textAt(x, 'cidrIpv6'))
        if (c) rules.push({ sg: null, cidr: c, port })
      }
    }
    const name = textAt(g, 'groupName')
    items.push({ id, vpcId: ok(VPC_ID)(textAt(g, 'vpcId')), name: name ? name.slice(0, NAME_MAX) : null, rules })
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

/** ELB — 자원 ID 와 그리는 칸. `arn` 은 대상 그룹을 잇는 데만 쓰고 저장하지 않는다 */
export type MapLbRead = Omit<MapLb, 'targetIds'> & { arn: string }

export function parseMapLoadBalancersPage(text: string): Page<MapLbRead> {
  const root = doc(text)
  const result = child(root, 'DescribeLoadBalancersResult')
  const items: MapLbRead[] = []
  let bad = 0
  for (const m of children(child(result, 'LoadBalancers'), 'member')) {
    const arn = textAt(m, 'LoadBalancerArn')
    const id = resourceIdOf(arn)
    if (!id || !arn) { bad++; continue }
    const subnetIds = children(child(m, 'AvailabilityZones'), 'member').map((z) => ok(SUBNET_ID)(textAt(z, 'SubnetId'))).filter((s): s is string => !!s)
    const groupIds = children(child(m, 'SecurityGroups'), 'member').map((g) => g.text.trim()).filter((g) => GROUP_ID.test(g)).sort()
    const name = textAt(m, 'LoadBalancerName')
    items.push({
      id, arn, name: name ? name.slice(0, NAME_MAX) : null, internet: textAt(m, 'Scheme') === 'internet-facing',
      vpcId: ok(VPC_ID)(textAt(m, 'VpcId')), subnetIds, groupIds,
    })
  }
  return { items, bad, next: nextOf(textAt(result, 'NextMarker')) }
}

/** 대상 그룹 — 묶인 로드 밸런서 ARN 들. 대상이 서버(`instance`)인 그룹만 화살표가 된다 */
export type MapTargetGroup = { arn: string; lbArns: string[]; instanceTargets: boolean }

export function parseTargetGroupsPage(text: string): Page<MapTargetGroup> {
  const root = doc(text)
  const result = child(root, 'DescribeTargetGroupsResult')
  const items: MapTargetGroup[] = []
  let bad = 0
  for (const m of children(child(result, 'TargetGroups'), 'member')) {
    const arn = textAt(m, 'TargetGroupArn')
    if (!arn || !resourceIdOf(arn) || arn.length > 2048) { bad++; continue }
    const lbArns = children(child(m, 'LoadBalancerArns'), 'member').map((x) => x.text.trim()).filter((x) => !!resourceIdOf(x))
    items.push({ arn, lbArns, instanceTargets: (textAt(m, 'TargetType') ?? 'instance') === 'instance' })
  }
  return { items, bad, next: nextOf(textAt(result, 'NextMarker')) }
}

/** 대상 상태 — 등록된 서버 ID(상태와 관계없이) */
export function parseTargetHealth(text: string): string[] {
  const root = doc(text)
  const result = child(root, 'DescribeTargetHealthResult')
  const ids = new Set<string>()
  for (const m of children(child(result, 'TargetHealthDescriptions'), 'member')) {
    const id = ok(INSTANCE_ID)(textAt(m, 'Target', 'Id'))
    if (id) ids.add(id)
  }
  return [...ids].sort()
}

export function parseMapDbPage(text: string): Page<MapDb> {
  const root = doc(text)
  const result = child(root, 'DescribeDBInstancesResult')
  const items: MapDb[] = []
  let bad = 0
  for (const d of children(child(result, 'DBInstances'), 'DBInstance')) {
    const id = resourceIdOf(textAt(d, 'DBInstanceArn'))
    if (!id) { bad++; continue }
    const sg = child(d, 'DBSubnetGroup')
    const subnetIds = children(child(sg, 'Subnets'), 'Subnet').map((s) => ok(SUBNET_ID)(textAt(s, 'SubnetIdentifier'))).filter((s): s is string => !!s)
    const groupIds = children(child(d, 'VpcSecurityGroups'), 'VpcSecurityGroupMembership')
      .map((g) => textAt(g, 'VpcSecurityGroupId') ?? '').filter((g) => GROUP_ID.test(g)).sort()
    const name = textAt(d, 'DBInstanceIdentifier')
    items.push({
      id, name: name ? name.slice(0, NAME_MAX) : null, publicAccess: textAt(d, 'PubliclyAccessible') === 'true',
      vpcId: ok(VPC_ID)(textAt(sg, 'VpcId')), subnetIds, groupIds,
    })
  }
  return { items, bad, next: nextOf(textAt(result, 'Marker')) }
}

// ── 모으기 ─────────────────────────────────────────────────────

/** 리전마다 읽은 것 — `lbs` · `dbs` 가 null 이면 그 종류는 권한이 없었다(`DENIED`) */
export type MapRegionRead = {
  region: string
  vpcs: MapVpc[]
  subnets: Omit<MapSubnet, 'public'>[]
  routeTables: MapRouteTable[]
  gateways: MapGateway[]
  peerings: MapPeering[]
  servers: MapServer[]
  groups: MapGroup[]
  lbs: MapLbRead[] | null
  targetGroups: { tg: MapTargetGroup; instanceIds: string[] }[] | null
  dbs: MapDb[] | null
}

/** 공개 서브넷 — 연결된 표, 없으면 VPC 의 기본 표에 인터넷 게이트웨이로 가는 기본 경로가 있는가(03-flows 43) */
export function publicSubnets(subnets: readonly { id: string; vpcId: string }[], tables: readonly MapRouteTable[]): Set<string> {
  const explicit = new Map<string, boolean>()
  for (const t of tables) for (const s of t.subnetIds) explicit.set(s, (explicit.get(s) ?? false) || t.toInternet)
  const mainOf = new Map<string, boolean>()
  for (const t of tables) if (t.main) mainOf.set(t.vpcId, t.toInternet)
  const out = new Set<string>()
  for (const s of subnets) {
    const pub = explicit.has(s.id) ? explicit.get(s.id)! : (mainOf.get(s.vpcId) ?? false)
    if (pub) out.add(s.id)
  }
  return out
}

/**
 * 리전들의 읽은 것 → 저장할 그림 재료 + 넣지 못한 자원. `resources` 는 그날 자원 목록(자원 ID · 종류) — 그리지 않는 종류 ·
 * 권한이 없던 종류를 넣지 못한 자원으로 옮기는 데 쓴다.
 */
export function buildCloudMap(
  reads: readonly MapRegionRead[], resources: readonly { resourceId: string; resourceType: string }[],
): { map: CloudMapData; unplaced: Unplaced[] } {
  const map: CloudMapData = { v: 1, vpcs: [], subnets: [], servers: [], lbs: [], dbs: [], groups: [], gateways: [], peerings: [] }
  const unplaced: Unplaced[] = []
  const deniedLb = reads.some((r) => r.lbs === null || r.targetGroups === null)
  const deniedDb = reads.some((r) => r.dbs === null)
  for (const r of reads) {
    map.vpcs.push(...r.vpcs)
    const pub = publicSubnets(r.subnets, r.routeTables)
    map.subnets.push(...r.subnets.map((s) => ({ ...s, public: pub.has(s.id) })))
    map.gateways.push(...r.gateways)
    map.peerings.push(...r.peerings)
    map.groups.push(...r.groups)
    map.servers.push(...r.servers)
    const targets = new Map<string, Set<string>>()
    for (const { tg, instanceIds } of r.targetGroups ?? []) {
      if (!tg.instanceTargets) continue
      for (const lb of tg.lbArns) {
        const set = targets.get(lb) ?? new Set<string>()
        for (const i of instanceIds) set.add(i)
        targets.set(lb, set)
      }
    }
    if (r.lbs && r.targetGroups) {
      for (const { arn, ...lb } of r.lbs) map.lbs.push({ ...lb, targetIds: [...(targets.get(arn) ?? [])].sort() })
    }
    if (r.dbs) map.dbs.push(...r.dbs)
  }
  dedupe(map)

  // 서브넷 · VPC 를 알 수 없는 자원은 그림 밖으로(NO_PLACE)
  const subnetIds = new Set(map.subnets.map((s) => s.id))
  const place = <T extends { id: string }>(list: T[], type: string, has: (x: T) => boolean): T[] =>
    list.filter((x) => (has(x) ? true : (unplaced.push({ id: x.id, type, reason: 'NO_PLACE' }), false)))
  map.servers = place(map.servers, 'ec2:instance', (s) => !!s.subnetId && subnetIds.has(s.subnetId))
  map.lbs = place(map.lbs, 'elasticloadbalancing:loadbalancer', (l) => l.subnetIds.some((s) => subnetIds.has(s)))
  map.dbs = place(map.dbs, 'rds:db', (d) => d.subnetIds.some((s) => subnetIds.has(s)))

  // 그리지 않는 종류 · 권한이 없던 종류(그날 자원 목록에서)
  const isLb = (t: string) => DRAWN_TYPES.LB.some((x) => t === x)
  const drawn = new Set([...map.servers, ...map.lbs, ...map.dbs].map((x) => x.id))
  for (const res of resources) {
    if (drawn.has(res.resourceId)) continue
    if (deniedLb && isLb(res.resourceType)) unplaced.push({ id: res.resourceId, type: res.resourceType, reason: 'DENIED' })
    else if (deniedDb && res.resourceType === 'rds:db') unplaced.push({ id: res.resourceId, type: res.resourceType, reason: 'DENIED' })
    else if ((UNSUPPORTED_TYPES as readonly string[]).includes(res.resourceType)) {
      unplaced.push({ id: res.resourceId, type: res.resourceType, reason: 'UNSUPPORTED' })
    }
  }
  const seen = new Set<string>()
  const list = unplaced.filter((u) => (seen.has(u.id) ? false : (seen.add(u.id), true)))
    .sort((a, b) => a.reason.localeCompare(b.reason) || a.type.localeCompare(b.type) || a.id.localeCompare(b.id))
  return { map, unplaced: list }
}

function dedupe(m: CloudMapData): void {
  const uniq = <T extends { id: string }>(xs: T[]): T[] => {
    const s = new Set<string>()
    return xs.filter((x) => (s.has(x.id) ? false : (s.add(x.id), true)))
  }
  m.vpcs = uniq(m.vpcs); m.subnets = uniq(m.subnets); m.servers = uniq(m.servers); m.lbs = uniq(m.lbs); m.dbs = uniq(m.dbs)
  m.groups = uniq(m.groups); m.peerings = uniq(m.peerings)
  const gw = new Set<string>()
  m.gateways = m.gateways.filter((g) => (gw.has(`${g.id}/${g.vpcId}`) ? false : (gw.add(`${g.id}/${g.vpcId}`), true)))
}

// ── 저장분 꼴 확인(rulebook 02-data "jsonb 를 쓸 때") ─────────────

const isStr = (v: unknown): v is string => typeof v === 'string'
const isStrOrNull = (v: unknown) => v === null || isStr(v)
const isStrArr = (v: unknown): v is string[] => Array.isArray(v) && v.every(isStr)
const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/** DB 에서 읽은 값이 `CloudMapData` 꼴인가 — 틀리면 null(그림 없음으로 다룬다) */
export function asCloudMapData(raw: unknown): CloudMapData | null {
  if (!isObj(raw) || raw.v !== 1) return null
  const arr = (k: string, f: (x: Record<string, unknown>) => boolean) => Array.isArray(raw[k]) && (raw[k] as unknown[]).every((x) => isObj(x) && f(x))
  const good =
    arr('vpcs', (x) => isStr(x.id) && isStr(x.region) && isStrOrNull(x.cidr) && isStrOrNull(x.name))
    && arr('subnets', (x) => isStr(x.id) && isStr(x.vpcId) && isStrOrNull(x.cidr) && isStrOrNull(x.az) && isStrOrNull(x.name) && typeof x.public === 'boolean')
    && arr('servers', (x) => isStr(x.id) && isStrOrNull(x.name) && isStrOrNull(x.vpcId) && isStrOrNull(x.subnetId) && isStrOrNull(x.privateIp) && typeof x.publicIp === 'boolean' && isStrArr(x.groupIds))
    && arr('lbs', (x) => isStr(x.id) && isStrOrNull(x.name) && typeof x.internet === 'boolean' && isStrOrNull(x.vpcId) && isStrArr(x.subnetIds) && isStrArr(x.groupIds) && isStrArr(x.targetIds))
    && arr('dbs', (x) => isStr(x.id) && isStrOrNull(x.name) && typeof x.publicAccess === 'boolean' && isStrOrNull(x.vpcId) && isStrArr(x.subnetIds) && isStrArr(x.groupIds))
    && arr('groups', (x) => isStr(x.id) && isStrOrNull(x.vpcId) && isStrOrNull(x.name) && Array.isArray(x.rules)
      && (x.rules as unknown[]).every((r) => isObj(r) && isStrOrNull(r.sg) && isStrOrNull(r.cidr) && isStrOrNull(r.port)))
    && arr('gateways', (x) => isStr(x.id) && isStr(x.vpcId) && (x.kind === 'IGW' || x.kind === 'NAT') && isStrOrNull(x.subnetId))
    && arr('peerings', (x) => isStr(x.id) && isStr(x.a) && isStr(x.b))
  return good ? (raw as unknown as CloudMapData) : null
}

export function asUnplaced(raw: unknown): Unplaced[] {
  if (!Array.isArray(raw)) return []
  return raw.filter((u): u is Unplaced => isObj(u) && isStr(u.id) && isStr(u.type) && (UNPLACED_REASONS as readonly unknown[]).includes(u.reason))
}

// ── 화살표(허용된 접속 방향) ───────────────────────────────────

/** 그림의 자원 하나 — 인터넷은 `INTERNET` */
export const INTERNET = 'internet'
export type MapNodeKind = 'SERVER' | 'LB' | 'DB'
export type MapEdge = { from: string; to: string; ports: string[] }

const toNum = (ip: string): number => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0)
function v4Range(c: string): [number, number] | null {
  if (!CIDR4.test(c)) return null
  const [ip, bits] = c.split('/') as [string, string]
  const b = Number(bits)
  if (!ipv4(ip) || b > 32) return null
  const size = 2 ** (32 - b)
  const start = Math.floor(toNum(ip) / size) * size
  return [start, start + size - 1]
}
/** 주소가 대역 안인가(IPv4) */
export function ipInCidr(ip: string, c: string): boolean {
  const r = v4Range(c)
  if (!r || !ipv4(ip)) return false
  const n = toNum(ip)
  return n >= r[0] && n <= r[1]
}
/** 대역 a 가 대역 b 안에 드는가(IPv4) */
export function cidrWithin(a: string, b: string): boolean {
  const x = v4Range(a)
  const y = v4Range(b)
  return !!x && !!y && x[0] >= y[0] && x[1] <= y[1]
}

/** 인터넷에서 바로 닿는 자원인가(03-flows 43 화살표 ②) */
export function reachableFromInternet(m: CloudMapData, id: string): boolean {
  const pub = new Set(m.subnets.filter((s) => s.public).map((s) => s.id))
  const s = m.servers.find((x) => x.id === id)
  if (s) return s.publicIp && !!s.subnetId && pub.has(s.subnetId)
  const l = m.lbs.find((x) => x.id === id)
  if (l) return l.internet
  const d = m.dbs.find((x) => x.id === id)
  if (d) return d.publicAccess && d.subnetIds.some((x) => pub.has(x))
  return false
}

/**
 * 화살표 — 03-flows 43 "화살표" ① ~ ④. 같은 출발 · 도착은 하나로 합치고 포트를 모은다(포트 없는 규칙은 포트 글자 없이 센다).
 * 자기 자신으로 가는 화살표는 그리지 않는다. 결과는 출발 · 도착 순으로 정렬해 같은 저장분이면 늘 같다.
 */
export function mapEdges(m: CloudMapData): MapEdge[] {
  const groupsOf = new Map<string, string[]>()
  for (const s of m.servers) groupsOf.set(s.id, s.groupIds)
  for (const l of m.lbs) groupsOf.set(l.id, l.groupIds)
  for (const d of m.dbs) groupsOf.set(d.id, d.groupIds)
  const membersOf = new Map<string, string[]>()
  for (const [id, gs] of groupsOf) for (const g of gs) membersOf.set(g, [...(membersOf.get(g) ?? []), id])
  const subnetCidr = new Map(m.subnets.map((s) => [s.id, s.cidr]))
  const rulesOf = new Map(m.groups.map((g) => [g.id, g.rules]))

  const edges = new Map<string, { from: string; to: string; ports: Set<string> }>()
  const add = (from: string, to: string, port: string | null) => {
    if (from === to) return
    const k = `${from}\u0000${to}`
    const e = edges.get(k) ?? { from, to, ports: new Set<string>() }
    if (port) e.ports.add(port)
    edges.set(k, e)
  }

  const inCidr = (id: string, c: string): boolean => {
    const s = m.servers.find((x) => x.id === id)
    if (s) return !!s.privateIp && ipInCidr(s.privateIp, c)
    const sub = (m.lbs.find((x) => x.id === id) ?? m.dbs.find((x) => x.id === id))?.subnetIds ?? []
    return sub.some((x) => { const sc = subnetCidr.get(x); return !!sc && cidrWithin(sc, c) })
  }

  for (const [to, gs] of groupsOf) {
    for (const g of gs) {
      for (const r of rulesOf.get(g) ?? []) {
        if (r.sg) {
          for (const from of membersOf.get(r.sg) ?? []) add(from, to, r.port)
        } else if (r.cidr === OPEN_V4 || r.cidr === OPEN_V6) {
          if (reachableFromInternet(m, to)) add(INTERNET, to, r.port)
        } else if (r.cidr) {
          for (const from of groupsOf.keys()) if (inCidr(from, r.cidr)) add(from, to, r.port)
        }
      }
    }
  }
  const known = new Set(groupsOf.keys())
  for (const l of m.lbs) for (const t of l.targetIds) if (known.has(t)) add(l.id, t, null)

  return [...edges.values()]
    .map((e) => ({ from: e.from, to: e.to, ports: [...e.ports].sort() }))
    .sort((a, b) => a.from.localeCompare(b.from) || a.to.localeCompare(b.to))
}

/** 모든 주소 허용 규칙이 있지만 인터넷에서 닿지 않는 자원 — 상자 보조 줄 "모든 주소 허용" */
export function openButUnreachable(m: CloudMapData): Set<string> {
  const rulesOf = new Map(m.groups.map((g) => [g.id, g.rules]))
  const out = new Set<string>()
  for (const x of [...m.servers, ...m.lbs, ...m.dbs]) {
    const open = x.groupIds.some((g) => (rulesOf.get(g) ?? []).some((r) => r.cidr === OPEN_V4 || r.cidr === OPEN_V6))
    if (open && !reachableFromInternet(m, x.id)) out.add(x.id)
  }
  return out
}
