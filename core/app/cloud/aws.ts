// AWS 자원 목록 어댑터(03-decisions 13-280 ② · 리뷰 R-233). 06-tech-choices "특정 클라우드 SDK 를 앱 코드에 넣지 않는다" 에 따라
// SDK 없이 Node 내장 `crypto` 로 서명(Signature Version 4)한다.
//
// 자격은 두 길뿐이다 — **오래 쓰는 접근 키를 받지 않는다**(08-cloud "장기 액세스 키를 만들지 않는다").
//   1. 운영 서버의 EC2 인스턴스 역할(인스턴스 메타데이터 IMDSv2)
//   2. `CLOUD_AWS_ROLE_ARN` 이 있으면 1 의 자격으로 그 역할을 맡는다(`sts:AssumeRole`, 15분) — 다른 계정의 읽기 전용 역할
// 자격 · 역할 ARN · 응답 본문은 로그 · 화면 · 오류 메시지에 남기지 않는다(절대 규칙 9).

import { createHash, createHmac } from 'node:crypto'
import { CloudParseError, isAwsRegion, isRoleArn, parseAwsPage, type CloudItem } from '@/core/domain/cloud/parse'

/** 요청 한 번 — 시험이 응답을 흉내 낼 때 바꾼다. 본문 글자를 돌려주고, 2xx 가 아니면 `CloudHttpError` */
export type CloudFetch = (req: { url: string; method: 'GET' | 'POST' | 'PUT'; headers: Record<string, string>; body?: string }) => Promise<string>

export class CloudHttpError extends Error {
  constructor(readonly status: number) { super(`클라우드 응답 ${status}`) }
}
export class CloudNetworkError extends Error {
  constructor() { super('클라우드에 닿지 못했다') }
}
export class CloudConfigError extends Error {
  constructor() { super('클라우드 연동 설정 값이 비었거나 꼴이 틀렸다') }
}
export class CloudAuthError extends Error {
  constructor() { super('클라우드 자격을 받지 못했다') }
}

export const realCloudFetch: CloudFetch = async (req) => {
  let res: Response
  try {
    // 리디렉션을 따르지 않는다 — 서명한 요청이 다른 곳으로 가지 않게(PC 보안 상태 수집과 같은 판단)
    res = await fetch(req.url, { method: req.method, headers: req.headers, body: req.body, redirect: 'error', signal: AbortSignal.timeout(30_000) })
  } catch {
    // fetch 의 오류에는 주소가 섞일 수 있다 — 원인을 넘기지 않는다
    throw new CloudNetworkError()
  }
  if (!res.ok) throw new CloudHttpError(res.status)
  return res.text()
}

type Creds = { accessKeyId: string; secretAccessKey: string; sessionToken: string | null }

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

/** 서명 시각 — 시험이 바꾼다 */
let clock = (): Date => new Date()
export function setSigningClock(f: () => Date): void { clock = f }

/** Signature Version 4 — 헤더 서명(host · x-amz-date · content-type · 세션 토큰). 질의 문자열은 쓰지 않는다 */
export function signed(
  c: Creds,
  r: { method: 'POST' | 'GET'; host: string; path: string; region: string; service: string; contentType: string; body: string },
): { url: string; method: 'POST' | 'GET'; headers: Record<string, string>; body: string } {
  const amzDate = clock().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '')
  const day = amzDate.slice(0, 8)
  const headers: Record<string, string> = { 'content-type': r.contentType, host: r.host, 'x-amz-date': amzDate }
  if (c.sessionToken) headers['x-amz-security-token'] = c.sessionToken
  const names = Object.keys(headers).sort()
  const canonical = [r.method, r.path, '', ...names.map((n) => `${n}:${headers[n]!.trim()}`), '', names.join(';'), sha256(r.body)].join('\n')
  const scope = `${day}/${r.region}/${r.service}/aws4_request`
  const toSign = ['AWS4-HMAC-SHA256', amzDate, scope, sha256(canonical)].join('\n')
  const key = hmac(hmac(hmac(hmac(`AWS4${c.secretAccessKey}`, day), r.region), r.service), 'aws4_request')
  const signature = createHmac('sha256', key).update(toSign, 'utf8').digest('hex')
  const out: Record<string, string> = { ...headers, authorization: `AWS4-HMAC-SHA256 Credential=${c.accessKeyId}/${scope}, SignedHeaders=${names.join(';')}, Signature=${signature}` }
  delete out.host // fetch 가 넣는다 — 서명에는 들어 있다
  return { url: `https://${r.host}${r.path}`, method: r.method, headers: out, body: r.body }
}

/** 한 번의 대조에서 넘지 않는 쪽 수 — 응답이 다음 쪽을 끝없이 주어도 멈춘다(1000쪽 × 100개) */
const MAX_PAGES = 1000

/**
 * 자원 목록 전체 — Resource Explorer `ListResources`(관리형 정책 `AWSResourceExplorerReadOnlyAccess`). 설정 값:
 * `CLOUD_AWS_REGION`(검색 색인 · 기본 보기가 있는 리전, 필수) · `CLOUD_AWS_VIEW_ARN`(기본 보기 대신, 선택) · `CLOUD_AWS_ROLE_ARN`(다른 계정, 선택)
 */
export async function listAwsResources(f: CloudFetch, env: NodeJS.ProcessEnv = process.env): Promise<{ items: CloudItem[]; bad: number }> {
  const region = env.CLOUD_AWS_REGION?.trim() ?? ''
  if (!isAwsRegion(region)) throw new CloudConfigError()
  const roleArn = env.CLOUD_AWS_ROLE_ARN?.trim() || null
  if (roleArn && !isRoleArn(roleArn)) throw new CloudConfigError()
  const viewArn = env.CLOUD_AWS_VIEW_ARN?.trim() || null
  if (viewArn && !/^arn:aws[a-z-]*:resource-explorer-2:[a-z0-9-]+:\d{12}:view\/[\w./-]{1,256}$/.test(viewArn)) throw new CloudConfigError()

  const base = await instanceCreds(f)
  const creds = roleArn ? await assumeRole(f, base, roleArn) : base
  const host = `resource-explorer-2.${region}.amazonaws.com`
  const items: CloudItem[] = []
  let bad = 0
  let next: string | null = null
  for (let i = 0; i < MAX_PAGES; i++) {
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
