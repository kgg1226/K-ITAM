// 외부 공개 서버(03-flows 42 · 03-decisions 13-319 · 리뷰 R-271). DB 를 쓰는 테스트다.
// 이 컨테이너에서는 AWS 로 나갈 수 없으므로 응답을 고정한다. 응답 꼴은 AWS API 참조 문서의 예시를 줄인 것,
// IP 는 문서용 대역(203.0.113.x · 198.51.100.x), 자원 ID · 자격은 지어낸 값이다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { CloudHttpError, type CloudFetch } from '@/core/app/cloud/aws'
import { cloudExposureDenied, collectCloudExposure } from '@/core/app/cloud/exposure'
import { proposePublicCandidates, publicServerTable } from '@/core/app/asset/public'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Conflict, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import {
  confirmPublicCandidate, countPendingPublicCandidates, countPublicServers, countPublicServersTx, dismissPublicCandidate, getAsset, listAssetPage,
} from '@/modules/lifecycle/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const SECRET = 'test-secret-not-real-4e1a'
const NOW = new Date('2026-12-24T06:40:00+09:00')
const ON = new Set<FeatureId>([...DEFAULT_ON, 'public-servers'])
const on = (c: Ctx): Ctx => ({ ...c, features: ON })
const admin = on(asCtx('u-admin', OLD_ADMIN))
const viewer = on(asCtx('u-viewer', { asset: 1 }))

const INSTANCES = `<DescribeInstancesResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><reservationSet><item><instancesSet>
  <item><instanceId>i-0aaa00000000000a1</instanceId><ipAddress>203.0.113.10</ipAddress><groupSet><item><groupId>sg-0a0a01</groupId></item></groupSet></item>
  <item><instanceId>i-0aaa00000000000a2</instanceId><ipAddress>203.0.113.11</ipAddress><groupSet><item><groupId>sg-0a0a02</groupId></item></groupSet></item>
  <item><instanceId>i-0aaa00000000000a3</instanceId><groupSet><item><groupId>sg-0a0a01</groupId></item></groupSet></item>
</instancesSet></item></reservationSet></DescribeInstancesResponse>`
const GROUPS = `<DescribeSecurityGroupsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><securityGroupInfo>
  <item><groupId>sg-0a0a01</groupId><ipPermissions><item><ipProtocol>tcp</ipProtocol><fromPort>443</fromPort><toPort>443</toPort>
    <ipRanges><item><cidrIp>0.0.0.0/0</cidrIp></item></ipRanges></item></ipPermissions></item>
  <item><groupId>sg-0a0a02</groupId><ipPermissions><item><ipProtocol>tcp</ipProtocol><fromPort>22</fromPort><toPort>22</toPort>
    <ipRanges><item><cidrIp>0.0.0.0/0</cidrIp></item></ipRanges></item></ipPermissions></item>
</securityGroupInfo></DescribeSecurityGroupsResponse>`
const LBS = `<DescribeLoadBalancersResponse xmlns="http://elasticloadbalancing.amazonaws.com/doc/2015-12-01/"><DescribeLoadBalancersResult><LoadBalancers/></DescribeLoadBalancersResult></DescribeLoadBalancersResponse>`
const DBS = `<DescribeDBInstancesResponse xmlns="http://rds.amazonaws.com/doc/2014-10-31/"><DescribeDBInstancesResult><DBInstances/></DescribeDBInstancesResult></DescribeDBInstancesResponse>`

/** 메타데이터(인스턴스 역할) · EC2 · ELB · RDS 를 흉내 낸다 */
function aws(opts: { instances?: string; status?: number } = {}) {
  const asked: { url: string; body?: string }[] = []
  const f: CloudFetch = vi.fn(async (req) => {
    asked.push({ url: req.url, body: req.body })
    if (req.url.startsWith('http://169.254.169.254/')) {
      if (req.url.endsWith('/api/token')) return 'imds-token'
      if (req.url.endsWith('/security-credentials/')) return 'kitam-instance-role\n'
      return JSON.stringify({ Code: 'Success', AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: SECRET, Token: 'session-not-real' })
    }
    if (opts.status) throw new CloudHttpError(opts.status)
    const body = req.body ?? ''
    if (body.includes('Action=DescribeInstances')) return opts.instances ?? INSTANCES
    if (body.includes('Action=DescribeSecurityGroups')) return GROUPS
    if (body.includes('Action=DescribeLoadBalancers')) return LBS
    if (body.includes('Action=DescribeDBInstances')) return DBS
    throw new Error(`모르는 요청 ${req.url}`)
  })
  return { f, asked }
}

const said: string[] = []
const featuresOn = (ids: readonly string[]) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...ids] }, update: { featuresOn: [...ids] } })

beforeEach(async () => {
  await cleanDb()
  said.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  process.env.CLOUD_PROVIDER = 'aws'
  process.env.CLOUD_AWS_REGION = 'ap-northeast-2'
  await featuresOn([...ON])
  for (const id of ['i-0aaa00000000000a1', 'i-0aaa00000000000a2', 'i-0aaa00000000000a3']) {
    await prisma.cloudResource.create({
      data: {
        provider: 'AWS', resourceId: id, arn: `arn:aws:ec2:ap-northeast-2:111122223333:instance/${id}`, resourceType: 'ec2:instance',
        region: 'ap-northeast-2', accountId: '111122223333', firstSeenAt: NOW, lastSeenAt: NOW,
      },
    })
  }
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of ['CLOUD_PROVIDER', 'CLOUD_AWS_REGION']) delete process.env[k]
})

const asset = (no: string, attrs: Record<string, unknown>) => prisma.asset.create({ data: { assetNo: no, name: `서버 ${no}`, attrs: attrs as never } })

describe('collectCloudExposure — 매일 판정', () => {
  it('공인 IP + 모든 주소 허용이면 외부 공개, 관리 포트면 wide. 생기면 이력 한 줄(수행자 없음 · system)', async () => {
    const web = await asset('CL-0001', { resource_id: 'i-0aaa00000000000a1' })
    const ssh = await asset('CL-0002', { resource_id: 'i-0aaa00000000000a2' })
    const inner = await asset('CL-0003', { resource_id: 'i-0aaa00000000000a3' })
    const { f, asked } = aws()
    const r = await collectCloudExposure(f, NOW)
    expect(r).toMatchObject({ ok: true, regions: 1, exposed: 2, changed: 2 })
    // 읽기 동작만 — 바꾸는 동작을 부르지 않는다
    const actions = asked.filter((a) => a.body).map((a) => /Action=(\w+)/.exec(a.body!)?.[1])
    expect(new Set(actions)).toEqual(new Set(['DescribeInstances', 'DescribeSecurityGroups', 'DescribeLoadBalancers', 'DescribeDBInstances']))

    const ev = await prisma.assetEvent.findMany({ where: { type: 'PUBLIC_EXPOSURE' }, orderBy: { assetId: 'asc' } })
    expect(ev.map((e) => e.assetId).sort()).toEqual([web.id, ssh.id].sort())
    expect(ev.every((e) => e.actorId === null && e.source === 'system')).toBe(true)

    const page = await listAssetPage(admin, { mark: 'public' })
    const byNo = new Map(page.rows.map((x) => [x.assetNo, x]))
    expect([...byNo.keys()].sort()).toEqual(['CL-0001', 'CL-0002'])
    expect(byNo.get('CL-0001')!.publicTag).toEqual({ wide: false, why: 'EC2' })
    expect(byNo.get('CL-0002')!.publicTag).toEqual({ wide: true, why: 'EC2' })

    const d = await getAsset(admin, ssh.id)
    expect(d.publicMark).toMatchObject({ exposed: true, address: '203.0.113.11', ports: ['22'], wide: true })
    expect((await getAsset(admin, inner.id)).publicMark ?? null).toBeNull()

    // 같은 판정으로 다시 돌면 이력이 늘지 않는다
    expect(await collectCloudExposure(aws().f, NOW)).toMatchObject({ ok: true, changed: 0 })
    expect(await prisma.assetEvent.count({ where: { type: 'PUBLIC_EXPOSURE' } })).toBe(2)
    // 자격 · 응답 본문을 로그에 남기지 않는다
    expect(said.join('\n')).not.toContain(SECRET)
  })

  it('판정이 풀리면 태그가 사라지고 이력이 한 줄 더', async () => {
    const web = await asset('CL-0001', { resource_id: 'i-0aaa00000000000a1' })
    await collectCloudExposure(aws().f, NOW)
    const closed = INSTANCES.replace('<ipAddress>203.0.113.10</ipAddress>', '')
    expect(await collectCloudExposure(aws({ instances: closed }).f, NOW)).toMatchObject({ ok: true, changed: 1 })
    const ev = await prisma.assetEvent.findMany({ where: { assetId: web.id, type: 'PUBLIC_EXPOSURE' }, orderBy: { occurredAt: 'asc' } })
    expect(ev.map((e) => (e.after as { exposed: boolean }).exposed)).toEqual([true, false])
    expect(await countPublicServers()).toBe(0)
  })

  it('권한 없음(403)이면 실행 기록 AUTH 만 남기고 이전 판정은 그대로', async () => {
    await asset('CL-0001', { resource_id: 'i-0aaa00000000000a1' })
    await collectCloudExposure(aws().f, NOW)
    expect(await collectCloudExposure(aws({ status: 403 }).f, new Date(NOW.getTime() + 86_400_000))).toEqual({ ok: false, reason: 'AUTH' })
    expect(await cloudExposureDenied()).toBe(true)
    expect(await countPublicServers()).toBe(1)
  })

  it('기능이 꺼져 있거나 공급자 · 자원이 없으면 아무것도 읽지 않는다', async () => {
    const { f, asked } = aws()
    await featuresOn(DEFAULT_ON)
    expect(await collectCloudExposure(f, NOW)).toEqual({ skipped: 'feature-off' })
    await featuresOn([...ON])
    delete process.env.CLOUD_PROVIDER
    expect(await collectCloudExposure(f, NOW)).toEqual({ skipped: 'no-provider' })
    process.env.CLOUD_PROVIDER = 'aws'
    await prisma.cloudResource.deleteMany()
    expect(await collectCloudExposure(f, NOW)).toEqual({ skipped: 'no-resources' })
    expect(asked).toEqual([])
  })
})

describe('외부 공개 후보 — 클라우드 밖', () => {
  it('도메인 확인이 찾은 IP 와 관리 IP 가 같은 서버를 후보로. 클라우드 자산 · 폐기 · 이미 답한 줄은 다시 올리지 않는다', async () => {
    const mail = await asset('SV-0003', { mgmt_ip: '198.51.100.24' })
    await asset('SV-0004', { mgmt_ip: '198.51.100.99' })
    await asset('CL-0009', { mgmt_ip: '198.51.100.24', resource_id: 'i-0aaa00000000000a1' })
    await prisma.asset.create({ data: { assetNo: 'SV-0005', name: '옛 서버', opStatus: 'DISPOSED', attrs: { mgmt_ip: '198.51.100.24' } as never } })
    expect(await proposePublicCandidates(new Set(['198.51.100.24']), NOW)).toEqual({ added: 1, released: 0 })
    expect(await proposePublicCandidates(new Set(['198.51.100.24']), NOW)).toEqual({ added: 0, released: 0 })
    expect(await countPendingPublicCandidates(admin)).toBe(1)

    const page = await listAssetPage(admin, { mark: 'candidate' })
    expect(page.rows.map((r) => [r.assetNo, r.publicCandidates])).toEqual([['SV-0003', ['198.51.100.24']]])

    // 조회만 하는 사람은 답할 수 없다
    await expect(confirmPublicCandidate(viewer, { id: mail.id, ip: '198.51.100.24' })).rejects.toBeInstanceOf(NotFound)
    await confirmPublicCandidate(admin, { id: mail.id, ip: '198.51.100.24' })
    // 이미 답한 줄 — 충돌
    await expect(dismissPublicCandidate(admin, { id: mail.id, ip: '198.51.100.24' })).rejects.toBeInstanceOf(Conflict)

    const d = await getAsset(admin, mail.id)
    expect(d.publicMark).toMatchObject({ exposed: true, why: 'CONFIRMED', address: '198.51.100.24' })
    const ev = await prisma.assetEvent.findFirst({ where: { assetId: mail.id, type: 'PUBLIC_CANDIDATE' } })
    expect(ev).toMatchObject({ actorId: 'u-admin', source: 'ui' })

    // 관리 IP 가 바뀌면 확인 줄이 풀리고 이력이 남는다
    await prisma.asset.update({ where: { id: mail.id }, data: { attrs: { mgmt_ip: '198.51.100.30' } as never } })
    expect(await proposePublicCandidates(new Set(), NOW)).toEqual({ added: 0, released: 1 })
    expect((await getAsset(admin, mail.id)).publicMark ?? null).toBeNull()
  })

  it('"아님" 이면 줄이 사라지고 같은 IP 는 다시 올리지 않는다', async () => {
    const mail = await asset('SV-0003', { mgmt_ip: '198.51.100.24' })
    await proposePublicCandidates(new Set(['198.51.100.24']), NOW)
    await dismissPublicCandidate(admin, { id: mail.id, ip: '198.51.100.24' })
    expect(await countPendingPublicCandidates(admin)).toBe(0)
    expect(await proposePublicCandidates(new Set(['198.51.100.24']), NOW)).toEqual({ added: 0, released: 0 })
    expect((await getAsset(admin, mail.id)).publicMark ?? null).toBeNull()
  })

  it('기능이 꺼져 있으면 답할 수 없고(404) 목록에 태그 · 후보가 없다', async () => {
    const mail = await asset('SV-0003', { mgmt_ip: '198.51.100.24' })
    await proposePublicCandidates(new Set(['198.51.100.24']), NOW)
    const off = asCtx('u-admin', OLD_ADMIN)
    await expect(confirmPublicCandidate(off, { id: mail.id, ip: '198.51.100.24' })).rejects.toBeInstanceOf(NotFound)
    const page = await listAssetPage(off, {})
    expect(page.rows[0]!.publicCandidates ?? []).toEqual([])
    expect(await countPendingPublicCandidates(off)).toBe(0)
  })
})

describe('정기 점검 "공개 서버 점검"', () => {
  it('건수 — 외부 공개 · 관리 포트 열림, 완료 창 표', async () => {
    await asset('CL-0001', { resource_id: 'i-0aaa00000000000a1' })
    await asset('CL-0002', { resource_id: 'i-0aaa00000000000a2' })
    await collectCloudExposure(aws().f, NOW)
    expect(await prisma.$transaction((tx) => countPublicServersTx(tx))).toEqual({ servers: 2, wide: 1 })
    const t = await publicServerTable()
    expect(t.more).toBe(0)
    expect(t.rows.map((r) => [r.address, r.ports, r.wide])).toEqual([['203.0.113.10', ['443'], false], ['203.0.113.11', ['22'], true]])
  })
})
