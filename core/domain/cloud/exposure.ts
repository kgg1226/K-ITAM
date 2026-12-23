// 외부 공개 판정의 순수 부분(03-flows 42 · 03-decisions 13-319 · 리뷰 R-271). **DB · 네트워크를 import 하지 않는다**(절대 규칙 5).
//
// AWS Query API 응답(XML) 네 종류를 같은 모양으로 읽고, 자원마다 "외부 공개" 를 판정한다.
// - EC2 `DescribeInstances` — 인스턴스 ID · 공인 IP(인스턴스 · 네트워크 인터페이스 연결) · 보안그룹 ID
// - EC2 `DescribeSecurityGroups` — 보안그룹마다 **모든 주소**(0.0.0.0/0 · ::/0) 인바운드 규칙의 포트만
// - ELB `DescribeLoadBalancers` — 체계(internet-facing) · DNS 이름 · 보안그룹
// - RDS `DescribeDBInstances` — 공개 접속(PubliclyAccessible) · 접속 끝점 · VPC 보안그룹
// 응답 본문 · 태그 · 이름은 담지 않는다 — 판정에 쓰는 칸만.

import { CloudParseError, resourceIdOf } from './parse'
import { child, children, parseXml, textAt, type XmlNode } from './xml'

/** 모든 주소에 열리면 주황인 관리 · DB 포트(13-319 ① — 고정값) */
export const ADMIN_PORTS = [22, 3389, 3306, 5432, 1433, 27017, 6379] as const

/** 모든 포트(모든 프로토콜 규칙) */
export const ALL_PORTS = '*'

export type ExposureKind = 'EC2' | 'LB' | 'RDS'

export type Ec2Instance = { resourceId: string; publicIps: string[]; groupIds: string[] }
export type LoadBalancer = { resourceId: string; internet: boolean; dns: string | null; groupIds: string[] }
export type DbInstance = { resourceId: string; publiclyAccessible: boolean; address: string | null; groupIds: string[] }

/** 판정 한 줄 — `cloud_exposure` 와 같은 모양 */
export type ExposureRow = {
  resourceId: string
  kind: ExposureKind
  address: string | null
  openPorts: string[]
  exposed: boolean
  wide: boolean
}

const GROUP_ID = /^sg-[0-9a-f]{1,32}$/
const INSTANCE_ID = /^i-[0-9a-f]{1,32}$/
const IPV4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/
const HOST = /^[A-Za-z0-9.-]{1,255}$/

const isIpv4 = (v: string): boolean => {
  const m = IPV4.exec(v)
  return !!m && m.slice(1).every((x) => Number(x) <= 255)
}

function doc(text: string): XmlNode {
  const root = parseXml(text)
  if (localOf(root.name) === 'Response' && child(root, 'Errors')) throw new CloudParseError()
  return root
}
const localOf = (n: string) => n.split(':').pop() ?? n

/** 다음 쪽 표지(EC2 `nextToken` · ELB `NextMarker` · RDS `Marker`) */
const nextOf = (v: string | null): string | null => (v && v.length <= 4096 ? v : null)

// ── EC2 인스턴스 ────────────────────────────────────────────────

export function parseInstancesPage(text: string): { items: Ec2Instance[]; bad: number; next: string | null } {
  const root = doc(text)
  const items: Ec2Instance[] = []
  let bad = 0
  for (const r of children(child(root, 'reservationSet'), 'item')) {
    for (const i of children(child(r, 'instancesSet'), 'item')) {
      const id = textAt(i, 'instanceId') ?? ''
      if (!INSTANCE_ID.test(id)) { bad++; continue }
      const ips = new Set<string>()
      const top = textAt(i, 'ipAddress')
      if (top && isIpv4(top)) ips.add(top)
      const groups = new Set<string>()
      for (const g of children(child(i, 'groupSet'), 'item')) {
        const gid = textAt(g, 'groupId')
        if (gid && GROUP_ID.test(gid)) groups.add(gid)
      }
      for (const n of children(child(i, 'networkInterfaceSet'), 'item')) {
        const ip = textAt(n, 'association', 'publicIp')
        if (ip && isIpv4(ip)) ips.add(ip)
        for (const g of children(child(n, 'groupSet'), 'item')) {
          const gid = textAt(g, 'groupId')
          if (gid && GROUP_ID.test(gid)) groups.add(gid)
        }
      }
      items.push({ resourceId: id, publicIps: [...ips], groupIds: [...groups].sort() })
    }
  }
  return { items, bad, next: nextOf(textAt(root, 'nextToken')) }
}

// ── 보안그룹 ───────────────────────────────────────────────────

const OPEN_V4 = '0.0.0.0/0'
const OPEN_V6 = '::/0'
/** 포트가 없는 프로토콜(ICMP) — 포트로 세지 않는다 */
const NO_PORT = new Set(['icmp', 'icmpv6', '1', '58'])

/** 규칙 하나의 포트 글자 — 모든 프로토콜 · 0-65535 는 `*`. 포트가 없으면 null */
export function portOf(protocol: string, from: string | null, to: string | null): string | null {
  const p = protocol.toLowerCase()
  if (p === '-1' || p === 'all') return ALL_PORTS
  if (NO_PORT.has(p)) return null
  const a = Number(from)
  const b = Number(to)
  if (!Number.isInteger(a) || !Number.isInteger(b) || a < 0 || b > 65535 || a > b) return null
  if (a === 0 && b === 65535) return ALL_PORTS
  return a === b ? String(a) : `${a}-${b}`
}

/** 보안그룹 ID → 모든 주소에 열린 포트 */
export function parseGroupsPage(text: string): { groups: Map<string, string[]>; bad: number; next: string | null } {
  const root = doc(text)
  const groups = new Map<string, string[]>()
  let bad = 0
  for (const g of children(child(root, 'securityGroupInfo'), 'item')) {
    const id = textAt(g, 'groupId') ?? ''
    if (!GROUP_ID.test(id)) { bad++; continue }
    const open: string[] = []
    for (const r of children(child(g, 'ipPermissions'), 'item')) {
      const all = children(child(r, 'ipRanges'), 'item').some((x) => textAt(x, 'cidrIp') === OPEN_V4)
        || children(child(r, 'ipv6Ranges'), 'item').some((x) => textAt(x, 'cidrIpv6') === OPEN_V6)
      if (!all) continue
      const port = portOf(textAt(r, 'ipProtocol') ?? '', textAt(r, 'fromPort'), textAt(r, 'toPort'))
      if (port) open.push(port)
    }
    groups.set(id, open)
  }
  return { groups, bad, next: nextOf(textAt(root, 'nextToken')) }
}

// ── 로드 밸런서 ────────────────────────────────────────────────

export function parseLoadBalancersPage(text: string): { items: LoadBalancer[]; bad: number; next: string | null } {
  const root = doc(text)
  const result = child(root, 'DescribeLoadBalancersResult')
  const items: LoadBalancer[] = []
  let bad = 0
  for (const m of children(child(result, 'LoadBalancers'), 'member')) {
    const id = resourceIdOf(textAt(m, 'LoadBalancerArn'))
    if (!id) { bad++; continue }
    const dns = textAt(m, 'DNSName')
    const groupIds = children(child(m, 'SecurityGroups'), 'member').map((g) => g.text.trim()).filter((g) => GROUP_ID.test(g)).sort()
    items.push({ resourceId: id, internet: textAt(m, 'Scheme') === 'internet-facing', dns: dns && HOST.test(dns) ? dns : null, groupIds })
  }
  return { items, bad, next: nextOf(textAt(result, 'NextMarker')) }
}

// ── RDS ────────────────────────────────────────────────────────

export function parseDbInstancesPage(text: string): { items: DbInstance[]; bad: number; next: string | null } {
  const root = doc(text)
  const result = child(root, 'DescribeDBInstancesResult')
  const items: DbInstance[] = []
  let bad = 0
  for (const d of children(child(result, 'DBInstances'), 'DBInstance')) {
    const id = resourceIdOf(textAt(d, 'DBInstanceArn'))
    if (!id) { bad++; continue }
    const address = textAt(d, 'Endpoint', 'Address')
    const groupIds = children(child(d, 'VpcSecurityGroups'), 'VpcSecurityGroupMembership')
      .map((g) => textAt(g, 'VpcSecurityGroupId') ?? '').filter((g) => GROUP_ID.test(g)).sort()
    items.push({ resourceId: id, publiclyAccessible: textAt(d, 'PubliclyAccessible') === 'true', address: address && HOST.test(address) ? address : null, groupIds })
  }
  return { items, bad, next: nextOf(textAt(result, 'Marker')) }
}

// ── 판정 ───────────────────────────────────────────────────────

const portStart = (p: string): number => (p === ALL_PORTS ? -1 : Number(p.split('-')[0]))

/** 포트 목록을 합쳐 정렬 — `*` 가 있으면 그것 하나 */
export function mergePorts(lists: readonly (readonly string[])[]): string[] {
  const all = new Set(lists.flat())
  if (all.has(ALL_PORTS)) return [ALL_PORTS]
  return [...all].sort((a, b) => portStart(a) - portStart(b) || a.localeCompare(b))
}

/** 관리 · DB 포트가 열렸는가(주황) — `*` 이거나 범위 안에 하나라도 */
export function isWide(ports: readonly string[]): boolean {
  return ports.some((p) => {
    if (p === ALL_PORTS) return true
    const [a, b] = p.split('-').map(Number)
    const lo = a!
    const hi = b ?? lo
    return ADMIN_PORTS.some((x) => x >= lo && x <= hi)
  })
}

/** 보안그룹 목록이 모든 주소에 연 포트 — 모르는 그룹은 건너뛴다(다른 리전 · 권한 밖) */
const portsOf = (groupIds: readonly string[], groups: ReadonlyMap<string, readonly string[]>): string[] =>
  mergePorts(groupIds.map((g) => groups.get(g) ?? []))

/**
 * 판정(03-flows 42 "규칙"). 줄은 공인 IP · 인터넷 연결 · 공개 접속이 있는 자원만 — 그 밖은 줄이 없다.
 * EC2 — 공인 IP + 모든 주소 규칙이 하나라도 → 외부 공개, 공인 IP 만 → 근거 줄만(exposed 거짓).
 * 로드 밸런서 — internet-facing 이면 외부 공개(보안그룹이 없으면 포트 없음).
 * RDS — 공개 접속 + 모든 주소 규칙 → 외부 공개, 공개 접속만 → 근거 줄만.
 */
export function judgeExposure(
  input: { instances: readonly Ec2Instance[]; loadBalancers: readonly LoadBalancer[]; databases: readonly DbInstance[]; groups: ReadonlyMap<string, readonly string[]> },
): ExposureRow[] {
  const rows: ExposureRow[] = []
  for (const i of input.instances) {
    if (i.publicIps.length === 0) continue
    const ports = portsOf(i.groupIds, input.groups)
    rows.push({ resourceId: i.resourceId, kind: 'EC2', address: [...i.publicIps].sort()[0]!, openPorts: ports, exposed: ports.length > 0, wide: isWide(ports) })
  }
  for (const l of input.loadBalancers) {
    if (!l.internet) continue
    const ports = portsOf(l.groupIds, input.groups)
    rows.push({ resourceId: l.resourceId, kind: 'LB', address: l.dns, openPorts: ports, exposed: true, wide: isWide(ports) })
  }
  for (const d of input.databases) {
    if (!d.publiclyAccessible) continue
    const ports = portsOf(d.groupIds, input.groups)
    rows.push({ resourceId: d.resourceId, kind: 'RDS', address: d.address, openPorts: ports, exposed: ports.length > 0, wide: isWide(ports) })
  }
  // 같은 자원 ID 가 둘이면(리전이 다른 같은 이름 DB 등) 앞 줄 하나
  const seen = new Set<string>()
  return rows.filter((r) => (seen.has(r.resourceId) ? false : (seen.add(r.resourceId), true)))
}

/** 화면 · 완료 창의 포트 글자 — `*` 는 받은 말로 */
export function portsText(ports: readonly string[], allWord: string): string {
  return ports.map((p) => (p === ALL_PORTS ? allWord : p)).join(', ')
}

/** 포트 하나가 관리 · DB 포트를 품는가(주황 표시 단위) */
export const isWidePort = (p: string): boolean => isWide([p])
