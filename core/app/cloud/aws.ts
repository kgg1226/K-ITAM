// AWS 자원 목록 어댑터(03-decisions 13-280 ② · 리뷰 R-233). 06-tech-choices "특정 클라우드 SDK 를 앱 코드에 넣지 않는다" 에 따라
// SDK 없이 Node 내장 `crypto` 로 서명(Signature Version 4)한다.
//
// 자격은 세 길이다(08-cloud "장기 액세스 키를 만들지 않는다" 의 예외는 3 하나 — 13-342 ③).
//   1. 운영 서버의 EC2 인스턴스 역할(인스턴스 메타데이터 IMDSv2)
//   2. `CLOUD_AWS_ROLE_ARN` 이 있으면 1 · 3 의 자격으로 그 역할을 맡는다(`sts:AssumeRole`, 15분) — 다른 계정의 읽기 전용 역할
//   3. AWS 밖 설치처 — 최고 관리자가 화면에서 넣은 읽기 전용 접근 키(DB 에 암호문, core/app/cloud/credential.ts). 백업용
//      `AWS_ACCESS_KEY_ID`(.env)는 쓰지 않는다 — 권한이 다르다
// 자격 · 역할 ARN · 응답 본문은 로그 · 화면 · 오류 메시지에 남기지 않는다(절대 규칙 9).

import { createHash, createHmac } from 'node:crypto'
import { CloudParseError, isAwsRegion, isRoleArn, parseAwsPage, type CloudItem } from '@/core/domain/cloud/parse'
import { billRange, parseAccountsPage, parseCostPage, type CloudBillRow } from '@/core/domain/cloud/bill'
import { parseBackupPage, type CloudBackupItem } from '@/core/domain/cloud/backup'
import {
  parseDbInstancesPage, parseGroupsPage, parseInstancesPage, parseLoadBalancersPage, type DbInstance, type Ec2Instance, type LoadBalancer,
} from '@/core/domain/cloud/exposure'
import {
  parseInternetGatewaysPage, parseMapDbPage, parseMapGroupsPage, parseMapInstancesPage, parseMapLoadBalancersPage, parseNatGatewaysPage,
  parsePeeringsPage, parseRouteTablesPage, parseSubnetsPage, parseTargetGroupsPage, parseTargetHealth, parseVpcsPage, type MapRegionRead,
} from '@/core/domain/cloud/map'

/** 요청 한 번 — 테스트가 응답을 흉내 낼 때 바꾼다. 본문 글자를 돌려주고, 2xx 가 아니면 `CloudHttpError` */
export type CloudFetch = (req: { url: string; method: 'GET' | 'POST' | 'PUT'; headers: Record<string, string>; body?: string }) => Promise<string>

export class CloudHttpError extends Error {
  constructor(readonly status: number) { super(`클라우드 응답 ${status}`) }
}
export class CloudNetworkError extends Error {
  constructor() { super('클라우드에 닿지 못했다') }
}
export class CloudConfigError extends Error {
  constructor() { super('클라우드 연동 설정 값이 비었거나 형식이 틀렸다') }
}
export class CloudAuthError extends Error {
  constructor() { super('클라우드 자격을 받지 못했다') }
}

export const realCloudFetch: CloudFetch = async (req) => {
  let res: Response
  try {
    // 리디렉션을 따르지 않는다 — 서명한 요청이 다른 곳으로 가지 않게(PC 보안 상태 수집과 같은 판단)
    // GET 은 본문을 싣지 않는다(빈 글자도 fetch 가 거절한다 — AWS Backup 목록)
    res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.method === 'GET' ? undefined : req.body, redirect: 'error', signal: AbortSignal.timeout(30_000) })
  } catch {
    // fetch 의 오류에는 주소가 섞일 수 있다 — 원인을 넘기지 않는다
    throw new CloudNetworkError()
  }
  if (!res.ok) throw new CloudHttpError(res.status)
  return res.text()
}

export type Creds = { accessKeyId: string; secretAccessKey: string; sessionToken: string | null }

/** 인스턴스 메타데이터(IMDSv2) — 링크 로컬 주소라 서버 밖으로 나가지 않는다. 컨테이너에서 닿으려면 홉 제한 2(08-cloud) */
const IMDS = 'http://169.254.169.254'

async function instanceCreds(f: CloudFetch): Promise<Creds> {
  let token: string
  try {
    token = (await f({ url: `${IMDS}/latest/api/token`, method: 'PUT', headers: { 'x-aws-ec2-metadata-token-ttl-seconds': '300' } })).trim()
  } catch (e) {
    // 메타데이터에 닿지 못함 = AWS 밖이거나 역할이 없다 → 설정 문제
    if (e instanceof CloudHttpError || e instanceof CloudNetworkError) throw new CloudConfigError()
    throw e
  }
  const h = { 'x-aws-ec2-metadata-token': token }
  const role = (await f({ url: `${IMDS}/latest/meta-data/iam/security-credentials/`, method: 'GET', headers: h }).catch(asConfig)).trim().split('\n')[0]?.trim()
  if (!role || !/^[\w+=,.@-]{1,128}$/.test(role)) throw new CloudConfigError()
  const raw = await f({ url: `${IMDS}/latest/meta-data/iam/security-credentials/${role}`, method: 'GET', headers: h }).catch(asConfig)
  let j: { Code?: unknown; AccessKeyId?: unknown; SecretAccessKey?: unknown; Token?: unknown }
  try { j = JSON.parse(raw) } catch { throw new CloudParseError() }
  if (j.Code !== 'Success' || typeof j.AccessKeyId !== 'string' || typeof j.SecretAccessKey !== 'string') throw new CloudAuthError()
  return { accessKeyId: j.AccessKeyId, secretAccessKey: j.SecretAccessKey, sessionToken: typeof j.Token === 'string' ? j.Token : null }
}

/**
 * 인스턴스 역할이 있는 서버인가 — 메타데이터 토큰을 1초 안에 받으면 그렇다. 외부 연동 줄이 "인스턴스 역할" 과 [접근 키 입력] 을
 * 가르는 데 쓴다(screens 외부 연동 "AWS 읽기 연결"). 결과는 프로세스 동안 기억한다 — 서버가 AWS 안팎을 옮겨 다니지 않는다.
 * 닿지 않음 · 토큰 거절은 "없음" 이다. 테스트가 `fetchFn` 을 바꿔 넘기면 기억하지 않는다.
 */
let instanceRoleMemo: Promise<boolean> | null = null
export function hasInstanceRole(fetchFn?: CloudFetch): Promise<boolean> {
  if (fetchFn) return probeInstanceRole(fetchFn)
  instanceRoleMemo ??= probeInstanceRole(async (req) => {
    let res: Response
    try {
      res = await fetch(req.url, { method: req.method, headers: req.headers, redirect: 'error', signal: AbortSignal.timeout(1_000) })
    } catch { throw new CloudNetworkError() }
    if (!res.ok) throw new CloudHttpError(res.status)
    return res.text()
  })
  return instanceRoleMemo
}
async function probeInstanceRole(f: CloudFetch): Promise<boolean> {
  try {
    const token = (await f({ url: `${IMDS}/latest/api/token`, method: 'PUT', headers: { 'x-aws-ec2-metadata-token-ttl-seconds': '60' } })).trim()
    if (!token) return false
    const role = (await f({ url: `${IMDS}/latest/meta-data/iam/security-credentials/`, method: 'GET', headers: { 'x-aws-ec2-metadata-token': token } })).trim()
    return role.length > 0
  } catch {
    return false
  }
}

/**
 * 이번 호출의 자격 — 저장한 접근 키가 있으면 그것(AWS 밖 설치처), 없으면 인스턴스 역할. `CLOUD_AWS_ROLE_ARN` 이 있으면 그 자격으로 역할을 맡는다
 */
export async function resolveCreds(f: CloudFetch, stored: Creds | null, env: NodeJS.ProcessEnv = process.env): Promise<Creds> {
  const roleArn = env.CLOUD_AWS_ROLE_ARN?.trim() || null
  if (roleArn && !isRoleArn(roleArn)) throw new CloudConfigError()
  const base = stored ?? await instanceCreds(f)
  return roleArn ? assumeRole(f, base, roleArn) : base
}

function asConfig(e: unknown): never {
  if (e instanceof CloudHttpError || e instanceof CloudNetworkError) throw new CloudConfigError()
  throw e
}

/** 다른 계정의 읽기 전용 역할을 맡는다 — STS 전역 주소(us-east-1 서명), 15분 */
async function assumeRole(f: CloudFetch, base: Creds, roleArn: string): Promise<Creds> {
  const body = new URLSearchParams({
    Action: 'AssumeRole', Version: '2011-06-15', RoleArn: roleArn, RoleSessionName: 'k-itam-cloud-sync', DurationSeconds: '900',
  }).toString()
  const xml = await f(signed(base, {
    method: 'POST', host: 'sts.amazonaws.com', path: '/', region: 'us-east-1', service: 'sts',
    contentType: 'application/x-www-form-urlencoded; charset=utf-8', body,
  })).catch((e) => {
    if (e instanceof CloudHttpError && (e.status === 400 || e.status === 403)) throw new CloudAuthError()
    throw e
  })
  const pick = (tag: string): string | null => xml.match(new RegExp(`<${tag}>([^<]+)</${tag}>`))?.[1] ?? null
  const accessKeyId = pick('AccessKeyId')
  const secretAccessKey = pick('SecretAccessKey')
  const sessionToken = pick('SessionToken')
  if (!accessKeyId || !secretAccessKey || !sessionToken) throw new CloudParseError()
  return { accessKeyId, secretAccessKey, sessionToken }
}

const sha256 = (s: string): string => createHash('sha256').update(s, 'utf8').digest('hex')
const hmac = (key: Buffer | string, s: string): Buffer => createHmac('sha256', key).update(s, 'utf8').digest()

/** 서명 시각 — 테스트가 바꾼다 */
let clock = (): Date => new Date()
export function setSigningClock(f: () => Date): void { clock = f }

/** SigV4 질의 문자열 — 이름순, RFC 3986 부호화(`!'()*` 도 바꾼다) */
const sigEncode = (s: string): string => encodeURIComponent(s).replace(/[!'()*]/g, (ch) => `%${ch.charCodeAt(0).toString(16).toUpperCase()}`)
function canonicalQuery(q: Record<string, string> | undefined): string {
  if (!q) return ''
  return Object.keys(q).sort().map((k) => `${sigEncode(k)}=${sigEncode(q[k]!)}`).join('&')
}

/** Signature Version 4 — 헤더 서명(host · x-amz-date · content-type · 세션 토큰). 질의 문자열은 REST 꼴 GET(AWS Backup)에만 */
export function signed(
  c: Creds,
  r: { method: 'POST' | 'GET'; host: string; path: string; region: string; service: string; contentType: string; body: string; target?: string; query?: Record<string, string> },
): { url: string; method: 'POST' | 'GET'; headers: Record<string, string>; body: string } {
  const amzDate = clock().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const day = amzDate.slice(0, 8)
  const headers: Record<string, string> = { 'content-type': r.contentType, host: r.host, 'x-amz-date': amzDate }
  // JSON 1.1 꼴 API(Cost Explorer · Organizations)는 동작 이름을 머리에 싣는다 — 서명에 넣는다
  if (r.target) headers['x-amz-target'] = r.target
  if (c.sessionToken) headers['x-amz-security-token'] = c.sessionToken
  const names = Object.keys(headers).sort()
  const qs = canonicalQuery(r.query)
  const canonical = [r.method, r.path, qs, ...names.map((n) => `${n}:${headers[n]!.trim()}`), '', names.join(';'), sha256(r.body)].join('\n')
  const scope = `${day}/${r.region}/${r.service}/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n')
  const key = hmac(hmac(hmac(hmac(`AWS4${c.secretAccessKey}`, day), r.region), r.service), 'aws4_request')
  const signature = createHmac('sha256', key).update(toSign, 'utf8').digest('hex')
  const out: Record<string, string> = { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` }
  delete out.host // fetch 가 넣는다 — 서명에는 들어 있다
  return { url: `https://${r.host}${r.path}${qs ? `?${qs}` : ''}`, method: r.method, headers: out, body: r.body }
}

/** 한 번의 대조에서 넘지 않는 쪽 수 — 응답이 다음 쪽을 끝없이 주어도 멈춘다(1000쪽 × 100개) */
const MAX_PAGES = 1000

/**
 * 자원 목록 전체 — Resource Explorer `ListResources`(관리형 정책 `AWSResourceExplorerReadOnlyAccess`). 설정 값:
 * `CLOUD_AWS_REGION`(검색 색인 · 기본 보기가 있는 리전, 필수) · `CLOUD_AWS_VIEW_ARN`(기본 보기 대신, 선택) · `CLOUD_AWS_ROLE_ARN`(다른 계정, 선택)
 */
export async function listAwsResources(
  f: CloudFetch, env: NodeJS.ProcessEnv = process.env, opts: { stored?: Creds | null; creds?: Creds; maxPages?: number } = {},
): Promise<{ items: CloudItem[]; bad: number }> {
  const region = env.CLOUD_AWS_REGION?.trim() ?? ''
  if (!isAwsRegion(region)) throw new CloudConfigError()
  const viewArn = env.CLOUD_AWS_VIEW_ARN?.trim() || null
  if (viewArn && !/^arn:aws[a-z-]*:resource-explorer-2:[a-z0-9-]+:\d{12}:view\/[\w./-]{1,256}$/.test(viewArn)) throw new CloudConfigError()

  const creds = opts.creds ?? await resolveCreds(f, opts.stored ?? null, env)
  const host = `resource-explorer-2.${region}.amazonaws.com`
  const items: CloudItem[] = []
  let bad = 0
  let next: string | null = null
  for (let i = 0; i < (opts.maxPages ?? MAX_PAGES); i++) {
    const body = JSON.stringify({ MaxResults: 100, ...(viewArn ? { ViewArn: viewArn } : {}), ...(next ? { NextToken: next } : {}) })
    const text = await f(signed(creds, { method: 'POST', host, path: '/ListResources', region, service: 'resource-explorer-2', contentType: 'application/json', body }))
    let json: unknown
    try { json = JSON.parse(text) } catch { throw new CloudParseError() }
    const page = parseAwsPage(json)
    items.push(...page.items)
    bad += page.bad
    next = page.next
    if (!next) break
  }
  return { items, bad }
}

/** 백업 시각 수집이 한 리전에서 넘지 않는 쪽 수(1000개씩) */
const MAX_BACKUP_PAGES = 100

/**
 * 한 리전의 보호 자원과 마지막 백업 시각 — AWS Backup `ListProtectedResources`(동작 `backup:ListProtectedResources`, 03-flows 40 · 리뷰 R-291).
 * REST 꼴 GET `/resources/?maxResults=1000&nextToken=…`. 백업 기록 목록만 읽고 복구 지점 · 내용은 읽지 않는다. 권한이 없으면(403) `CloudAuthError`
 */
export async function listAwsProtectedResources(
  f: CloudFetch, creds: Creds, region: string, maxPages = MAX_BACKUP_PAGES,
): Promise<{ items: CloudBackupItem[]; bad: number }> {
  if (!isAwsRegion(region)) throw new CloudConfigError()
  const host = `backup.${region}.amazonaws.com`
  const items: CloudBackupItem[] = []
  let bad = 0
  let next: string | null = null
  for (let i = 0; i < maxPages; i++) {
    const query: Record<string, string> = { maxResults: '1000', ...(next ? { nextToken: next } : {}) }
    const text = await f(signed(creds, { method: 'GET', host, path: '/resources/', region, service: 'backup', contentType: 'application/json', body: '', query }))
      .catch((e) => {
        if (e instanceof CloudHttpError && e.status === 403) throw new CloudAuthError()
        throw e
      })
    let json: unknown
    try { json = JSON.parse(text) } catch { throw new CloudParseError() }
    const page = parseBackupPage(json)
    items.push(...page.items)
    bad += page.bad
    next = page.next
    if (!next) break
  }
  return { items, bad }
}

/** 외부 공개 판정이 한 리전 · 한 동작에서 넘지 않는 쪽 수 */
const MAX_EXPOSURE_PAGES = 100

/** Query API 꼴(EC2 · ELB · RDS) 요청 하나 — POST 양식 본문. 권한이 없으면(403) `CloudAuthError` */
async function awsQuery(
  f: CloudFetch, creds: Creds, region: string, service: 'ec2' | 'elasticloadbalancing' | 'rds', params: Record<string, string>,
): Promise<string> {
  if (!isAwsRegion(region)) throw new CloudConfigError()
  const body = Object.keys(params).sort().map((k) => `${sigEncode(k)}=${sigEncode(params[k]!)}`).join('&')
  return f(signed(creds, { method: 'POST', host: `${service}.${region}.amazonaws.com`, path: '/', region, service, contentType: 'application/x-www-form-urlencoded; charset=utf-8', body }))
    .catch((e) => {
      if (e instanceof CloudHttpError && e.status === 403) throw new CloudAuthError()
      throw e
    })
}

/** 쪽을 넘기며 모은다 — 다음 쪽 표지를 돌려주는 읽기 하나와 그 표지를 실을 칸 이름 */
async function pages<T>(read: (next: string | null) => Promise<{ items: T[]; bad: number; next: string | null }>): Promise<{ items: T[]; bad: number }> {
  const items: T[] = []
  let bad = 0
  let next: string | null = null
  for (let i = 0; i < MAX_EXPOSURE_PAGES; i++) {
    const page = await read(next)
    items.push(...page.items)
    bad += page.bad
    next = page.next
    if (!next) break
  }
  return { items, bad }
}

/**
 * 한 리전의 외부 공개 판정 재료(03-flows 42 · 리뷰 R-271) — 동작 넷 `ec2:DescribeInstances` · `ec2:DescribeSecurityGroups` ·
 * `elasticloadbalancing:DescribeLoadBalancers` · `rds:DescribeDBInstances`. 설정 목록만 읽고 바꾸지 않는다
 */
export async function listAwsExposureInputs(
  f: CloudFetch, creds: Creds, region: string,
): Promise<{ instances: Ec2Instance[]; groups: Map<string, string[]>; loadBalancers: LoadBalancer[]; databases: DbInstance[]; bad: number }> {
  const ec2 = { Version: '2016-11-15', MaxResults: '1000' }
  const instances = await pages((next) => awsQuery(f, creds, region, 'ec2', { Action: 'DescribeInstances', ...ec2, ...(next ? { NextToken: next } : {}) }).then(parseInstancesPage))
  const groups = new Map<string, string[]>()
  const g = await pages(async (next) => {
    const p = parseGroupsPage(await awsQuery(f, creds, region, 'ec2', { Action: 'DescribeSecurityGroups', ...ec2, ...(next ? { NextToken: next } : {}) }))
    return { items: [...p.groups], bad: p.bad, next: p.next }
  })
  for (const [id, ports] of g.items) groups.set(id, ports)
  const lbs = await pages((next) => awsQuery(f, creds, region, 'elasticloadbalancing', { Action: 'DescribeLoadBalancers', Version: '2015-12-01', PageSize: '400', ...(next ? { Marker: next } : {}) }).then(parseLoadBalancersPage))
  const dbs = await pages((next) => awsQuery(f, creds, region, 'rds', { Action: 'DescribeDBInstances', Version: '2014-10-31', MaxRecords: '100', ...(next ? { Marker: next } : {}) }).then(parseDbInstancesPage))
  return { instances: instances.items, groups, loadBalancers: lbs.items, databases: dbs.items, bad: instances.bad + g.bad + lbs.bad + dbs.bad }
}

/** 대상 그룹 하나씩 대상 상태를 읽는다 — 한 리전에서 넘지 않는 대상 그룹 수 */
const MAX_TARGET_GROUPS = 500

/** 권한이 없으면(403) null — 그 종류만 "넣지 못한 자원" 으로(03-flows 43 "권한 없음") */
async function orDenied<T>(read: () => Promise<T>): Promise<T | null> {
  try {
    return await read()
  } catch (e) {
    if (e instanceof CloudAuthError) return null
    throw e
  }
}

/**
 * 한 리전의 구성도 재료(03-flows 43 · 리뷰 R-294) — 08-cloud 읽기 정책의 Describe 동작만 부른다(구조 테스트 `cloud-map-readonly`).
 * VPC · 서브넷 · 라우팅 표 · 게이트웨이 · 피어링 · 서버 · 보안 그룹은 하나라도 권한이 없으면 `CloudAuthError`(그림 없음).
 * 로드 밸런서 · 대상 그룹 · DB 는 권한이 없으면 null(그 종류만 넣지 못한 자원)
 */
export async function listAwsMapInputs(f: CloudFetch, creds: Creds, region: string): Promise<MapRegionRead & { bad: number }> {
  const v = { Version: '2016-11-15' }
  const q = (action: string, next: string | null, extra: Record<string, string> = { MaxResults: '1000' }) =>
    awsQuery(f, creds, region, 'ec2', { Action: action, ...v, ...extra, ...(next ? { NextToken: next } : {}) })
  const vpcs = await pages(async (n) => parseVpcsPage(await q('DescribeVpcs', n), region))
  const subnets = await pages(async (n) => parseSubnetsPage(await q('DescribeSubnets', n)))
  const routeTables = await pages(async (n) => parseRouteTablesPage(await q('DescribeRouteTables', n, { MaxResults: '100' })))
  const igws = await pages(async (n) => parseInternetGatewaysPage(await q('DescribeInternetGateways', n, { MaxResults: '1000' })))
  const nats = await pages(async (n) => parseNatGatewaysPage(await q('DescribeNatGateways', n, { MaxResults: '1000' })))
  const peerings = await pages(async (n) => parsePeeringsPage(await q('DescribeVpcPeeringConnections', n, { MaxResults: '1000' })))
  const servers = await pages(async (n) => parseMapInstancesPage(await q('DescribeInstances', n)))
  const groups = await pages(async (n) => parseMapGroupsPage(await q('DescribeSecurityGroups', n)))

  const elb = (params: Record<string, string>) => awsQuery(f, creds, region, 'elasticloadbalancing', { Version: '2015-12-01', ...params })
  const lbs = await orDenied(() => pages(async (n) => parseMapLoadBalancersPage(await elb({ Action: 'DescribeLoadBalancers', PageSize: '400', ...(n ? { Marker: n } : {}) }))))
  const targetGroups = await orDenied(async () => {
    const tgs = await pages(async (n) => parseTargetGroupsPage(await elb({ Action: 'DescribeTargetGroups', PageSize: '400', ...(n ? { Marker: n } : {}) })))
    const out: { tg: (typeof tgs.items)[number]; instanceIds: string[] }[] = []
    for (const tg of tgs.items.slice(0, MAX_TARGET_GROUPS)) {
      const ids = tg.instanceTargets ? parseTargetHealth(await elb({ Action: 'DescribeTargetHealth', TargetGroupArn: tg.arn })) : []
      out.push({ tg, instanceIds: ids })
    }
    return { items: out, bad: tgs.bad }
  })
  const dbs = await orDenied(() => pages(async (n) => parseMapDbPage(await awsQuery(f, creds, region, 'rds', { Action: 'DescribeDBInstances', Version: '2014-10-31', MaxRecords: '100', ...(n ? { Marker: n } : {}) }))))

  const bad = [vpcs, subnets, routeTables, igws, nats, peerings, servers, groups, lbs, targetGroups, dbs].reduce((n, x) => n + (x?.bad ?? 0), 0)
  return {
    region, vpcs: vpcs.items, subnets: subnets.items, routeTables: routeTables.items, gateways: [...igws.items, ...nats.items], peerings: peerings.items,
    servers: servers.items, groups: groups.items, lbs: lbs?.items ?? null, targetGroups: targetGroups?.items ?? null, dbs: dbs?.items ?? null, bad,
  }
}

/** 청구액 수집이 넘지 않는 쪽 수 — 계정이 많은 조직도 13개월이면 몇 쪽이다 */
const MAX_COST_PAGES = 50

/**
 * 계정별 달 금액 — Cost Explorer `GetCostAndUsage`(동작 `ce:GetCostAndUsage`, 끝점은 us-east-1 하나). MONTHLY · 지표 UnblendedCost ·
 * 계정(LINKED_ACCOUNT)으로 묶음, 기록 종류 거르기 없음(세금 · 크레딧 · 환불 포함 — 03-flows 38). 관리 계정 자격이면 조직 전체,
 * 멤버 계정이면 그 계정만 나온다(08-cloud). `months` 로 줄이면 연결 확인용 한 달만 읽는다
 */
export async function getAwsCostAndUsage(f: CloudFetch, creds: Creds, now: Date, months?: number): Promise<CloudBillRow[]> {
  const range = billRange(now, months)
  const rows: CloudBillRow[] = []
  let next: string | null = null
  for (let i = 0; i < MAX_COST_PAGES; i++) {
    const body = JSON.stringify({
      TimePeriod: { Start: range.start, End: range.end }, Granularity: 'MONTHLY', Metrics: ['UnblendedCost'],
      GroupBy: [{ Type: 'DIMENSION', Key: 'LINKED_ACCOUNT' }], ...(next ? { NextPageToken: next } : {}),
    })
    const text = await f(signed(creds, {
      method: 'POST', host: 'ce.us-east-1.amazonaws.com', path: '/', region: 'us-east-1', service: 'ce',
      contentType: 'application/x-amz-json-1.1', body, target: 'AWSInsightsIndexService.GetCostAndUsage',
    }))
    let json: unknown
    try { json = JSON.parse(text) } catch { throw new CloudParseError() }
    const page = parseCostPage(json)
    rows.push(...page.rows)
    next = page.next
    if (!next) break
  }
  return rows
}

/**
 * 계정 별칭 — Organizations `ListAccounts`(동작 `organizations:ListAccounts`, 관리 계정만). 권한이 없거나 조직이 아니면 빈 목록 —
 * 별칭은 있으면 쓰는 값이라 수집을 실패로 만들지 않는다(13-344 ①)
 */
export async function listAwsAccountNames(f: CloudFetch, creds: Creds): Promise<Map<string, string>> {
  const names = new Map<string, string>()
  let next: string | null = null
  try {
    for (let i = 0; i < MAX_COST_PAGES; i++) {
      const body = JSON.stringify({ MaxResults: 20, ...(next ? { NextToken: next } : {}) })
      const text = await f(signed(creds, {
        method: 'POST', host: 'organizations.us-east-1.amazonaws.com', path: '/', region: 'us-east-1', service: 'organizations',
        contentType: 'application/x-amz-json-1.1', body, target: 'AWSOrganizationsV20161128.ListAccounts',
      }))
      const page = parseAccountsPage(JSON.parse(text))
      for (const [k, v] of page.names) names.set(k, v)
      next = page.next
      if (!next) break
    }
  } catch {
    return new Map()
  }
  return names
}
