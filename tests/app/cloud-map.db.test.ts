// 클라우드 네트워크 구성도 수집(03-flows 43 · 03-decisions 13-350 · 리뷰 R-294). DB 를 쓰는 테스트다.
// 이 컨테이너에서는 AWS 로 나갈 수 없으므로 응답을 고정한다. 응답 꼴은 AWS API 참조 문서의 예시를 줄인 것,
// IP 는 문서용 대역, 자원 ID · 자격은 지어낸 값이다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { CloudHttpError, type CloudFetch } from '@/core/app/cloud/aws'
import { collectCloudMap, readCloudMap } from '@/core/app/cloud/map'
import { DEFAULT_ON } from '@/core/domain/features'
import { cleanDb } from '../db/clean'

const SECRET = 'test-secret-not-real-7c21'
const NOW = new Date('2026-12-24T06:50:00+09:00')
const LATER = new Date('2026-12-25T06:50:00+09:00')
const ARN_LB = 'arn:aws:elasticloadbalancing:ap-northeast-2:111122223333:loadbalancer/app/web-alb/50dc6c495c0c9188'
const ARN_TG = 'arn:aws:elasticloadbalancing:ap-northeast-2:111122223333:targetgroup/web-tg/73e2d6bc24d8a067'

const ec2 = (a: string, b: string) => `<${a}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">${b}</${a}Response>`
const elb = (a: string, b: string) => `<${a}Response xmlns="http://elasticloadbalancing.amazonaws.com/doc/2015-12-01/"><${a}Result>${b}</${a}Result></${a}Response>`
const R: Record<string, string> = {
  DescribeVpcs: ec2('DescribeVpcs', '<vpcSet><item><vpcId>vpc-0a1</vpcId><cidrBlock>10.0.0.0/16</cidrBlock></item></vpcSet>'),
  DescribeSubnets: ec2('DescribeSubnets', `<subnetSet>
    <item><subnetId>subnet-0a</subnetId><vpcId>vpc-0a1</vpcId><cidrBlock>10.0.1.0/24</cidrBlock><availabilityZone>ap-northeast-2a</availabilityZone></item>
    <item><subnetId>subnet-1a</subnetId><vpcId>vpc-0a1</vpcId><cidrBlock>10.0.11.0/24</cidrBlock><availabilityZone>ap-northeast-2a</availabilityZone></item></subnetSet>`),
  DescribeRouteTables: ec2('DescribeRouteTables', `<routeTableSet>
    <item><vpcId>vpc-0a1</vpcId><associationSet><item><main>false</main><subnetId>subnet-0a</subnetId></item></associationSet>
      <routeSet><item><destinationCidrBlock>0.0.0.0/0</destinationCidrBlock><gatewayId>igw-0a</gatewayId></item></routeSet></item></routeTableSet>`),
  DescribeInternetGateways: ec2('DescribeInternetGateways', '<internetGatewaySet><item><internetGatewayId>igw-0a</internetGatewayId><attachmentSet><item><vpcId>vpc-0a1</vpcId></item></attachmentSet></item></internetGatewaySet>'),
  DescribeNatGateways: ec2('DescribeNatGateways', '<natGatewaySet/>'),
  DescribeVpcPeeringConnections: ec2('DescribeVpcPeeringConnections', '<vpcPeeringConnectionSet/>'),
  DescribeInstances: ec2('DescribeInstances', `<reservationSet><item><instancesSet>
    <item><instanceId>i-0e01</instanceId><instanceState><name>running</name></instanceState><subnetId>subnet-1a</subnetId><vpcId>vpc-0a1</vpcId><privateIpAddress>10.0.11.11</privateIpAddress><groupSet><item><groupId>sg-0eb</groupId></item></groupSet></item>
    <item><instanceId>i-0e02</instanceId><instanceState><name>running</name></instanceState><subnetId>subnet-1a</subnetId><vpcId>vpc-0a1</vpcId><privateIpAddress>10.0.11.12</privateIpAddress><groupSet><item><groupId>sg-0eb</groupId></item></groupSet></item>
  </instancesSet></item></reservationSet>`),
  DescribeSecurityGroups: ec2('DescribeSecurityGroups', `<securityGroupInfo>
    <item><groupId>sg-0a1b</groupId><vpcId>vpc-0a1</vpcId><ipPermissions><item><ipProtocol>tcp</ipProtocol><fromPort>443</fromPort><toPort>443</toPort><ipRanges><item><cidrIp>0.0.0.0/0</cidrIp></item></ipRanges></item></ipPermissions></item>
    <item><groupId>sg-0eb</groupId><vpcId>vpc-0a1</vpcId><ipPermissions><item><ipProtocol>tcp</ipProtocol><fromPort>8080</fromPort><toPort>8080</toPort><groups><item><groupId>sg-0a1b</groupId></item></groups></item></ipPermissions></item>
  </securityGroupInfo>`),
  DescribeLoadBalancers: elb('DescribeLoadBalancers', `<LoadBalancers><member><LoadBalancerArn>${ARN_LB}</LoadBalancerArn><LoadBalancerName>web-alb</LoadBalancerName><Type>application</Type><Scheme>internet-facing</Scheme><VpcId>vpc-0a1</VpcId>
    <AvailabilityZones><member><SubnetId>subnet-0a</SubnetId></member></AvailabilityZones><SecurityGroups><member>sg-0a1b</member></SecurityGroups></member></LoadBalancers>`),
  DescribeTargetGroups: elb('DescribeTargetGroups', `<TargetGroups><member><TargetGroupArn>${ARN_TG}</TargetGroupArn><TargetType>instance</TargetType><LoadBalancerArns><member>${ARN_LB}</member></LoadBalancerArns></member></TargetGroups>`),
  DescribeTargetHealth: elb('DescribeTargetHealth', '<TargetHealthDescriptions><member><Target><Id>i-0e01</Id></Target></member><member><Target><Id>i-0e02</Id></Target></member></TargetHealthDescriptions>'),
  DescribeDBInstances: `<DescribeDBInstancesResponse xmlns="http://rds.amazonaws.com/doc/2014-10-31/"><DescribeDBInstancesResult><DBInstances/></DescribeDBInstancesResult></DescribeDBInstancesResponse>`,
}

/** 메타데이터(인스턴스 역할) · EC2 · ELB · RDS 를 흉내 낸다. `deny` 에 든 동작은 403 */
function aws(deny: string[] = []) {
  const actions: string[] = []
  const f: CloudFetch = vi.fn(async (req) => {
    if (req.url.startsWith('http://169.254.169.254/')) {
      if (req.url.endsWith('/api/token')) return 'imds-token'
      if (req.url.endsWith('/security-credentials/')) return 'kitam-instance-role\n'
      return JSON.stringify({ Code: 'Success', AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: SECRET, Token: 'session-not-real' })
    }
    const action = /Action=([A-Za-z]+)/.exec(req.body ?? '')?.[1] ?? ''
    actions.push(action)
    if (deny.includes(action)) throw new CloudHttpError(403)
    const body = R[action]
    if (!body) throw new Error(`모르는 요청 ${action}`)
    return body
  })
  return { f, actions }
}

const said: string[] = []
const featuresOn = (ids: readonly string[]) =>
  prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...ids] }, update: { featuresOn: [...ids] } })
const resource = (resourceId: string, resourceType: string, arn = `arn:aws:ec2:ap-northeast-2:111122223333:instance/${resourceId}`) =>
  prisma.cloudResource.create({
    data: { provider: 'AWS', resourceId, arn, resourceType, region: 'ap-northeast-2', accountId: '111122223333', firstSeenAt: NOW, lastSeenAt: NOW },
  })

beforeEach(async () => {
  await cleanDb()
  said.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  process.env.CLOUD_PROVIDER = 'aws'
  process.env.CLOUD_AWS_REGION = 'ap-northeast-2'
  await featuresOn([...DEFAULT_ON, 'network-map', 'cloud-map'])
  await resource('i-0e01', 'ec2:instance')
  await resource('i-0e02', 'ec2:instance')
  await resource('50dc6c495c0c9188', 'elasticloadbalancing:loadbalancer/app', ARN_LB)
  await resource('fn-report', 'lambda:function', 'arn:aws:lambda:ap-northeast-2:111122223333:function:fn-report')
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of ['CLOUD_PROVIDER', 'CLOUD_AWS_REGION']) delete process.env[k]
})

describe('collectCloudMap — 매일 수집', () => {
  it('설정을 읽어 그림 재료 한 줄과 실행 기록을 남기고, 원장의 resource_id 로 자산을 잇는다', async () => {
    const a = await prisma.asset.create({ data: { assetNo: 'SV-0001', name: '웹 1', attrs: { resource_id: 'i-0e01' } as never } })
    const { f, actions } = aws()
    expect(await collectCloudMap(f, NOW)).toEqual({ ok: true, regions: 1, drawn: 3, unplaced: 1, errors: 0 })
    // 읽기 동작만 불렀다(08-cloud 읽기 정책)
    expect(actions.every((x) => /^(Describe|List|Get)/.test(x))).toBe(true)
    const run = await prisma.cloudSyncRun.findFirstOrThrow({ where: { kind: 'MAP' } })
    expect(run).toMatchObject({ ok: true, resources: 3, missing: 1 })

    const v = (await readCloudMap())!
    expect(v.collectedAt).toEqual(NOW)
    expect(v.failed).toBeNull()
    expect(v.map!.servers.map((s) => s.id)).toEqual(['i-0e01', 'i-0e02'])
    expect(v.map!.lbs[0]!.targetIds).toEqual(['i-0e01', 'i-0e02'])
    expect(v.map!.subnets.find((s) => s.id === 'subnet-0a')!.public).toBe(true)
    expect(v.unplaced).toEqual([{ id: 'fn-report', type: 'lambda:function', reason: 'UNSUPPORTED' }])
    expect(v.ledger.get('i-0e01')).toBe(a.id)
    expect(v.ledger.has('i-0e02')).toBe(false)
    // 자격 · 응답 본문은 로그에 남지 않는다(절대 규칙 9)
    expect(said.join('\n')).not.toContain(SECRET)
  })

  it('로드 밸런서 권한이 없으면 그 종류만 "권한 없음" 으로 넣지 못한 자원에 둔다', async () => {
    const { f } = aws(['DescribeLoadBalancers'])
    expect(await collectCloudMap(f, NOW)).toMatchObject({ ok: true, drawn: 2 })
    const v = (await readCloudMap())!
    expect(v.map!.lbs).toEqual([])
    expect(v.unplaced).toContainEqual({ id: '50dc6c495c0c9188', type: 'elasticloadbalancing:loadbalancer/app', reason: 'DENIED' })
  })

  it('서버 · 네트워크 권한이 없으면 실패로 남기고 이전 그림을 그대로 둔다', async () => {
    await collectCloudMap(aws().f, NOW)
    expect(await collectCloudMap(aws(['DescribeSubnets']).f, LATER)).toEqual({ ok: false, reason: 'AUTH' })
    const v = (await readCloudMap())!
    expect(v.collectedAt).toEqual(NOW)
    expect(v.map!.servers).toHaveLength(2)
    expect(v.failed).toEqual({ at: LATER, reason: 'AUTH' })
    expect(await prisma.cloudSyncRun.count({ where: { kind: 'MAP' } })).toBe(2)
  })

  it('기능이 꺼져 있거나 공급자가 없으면 아무것도 읽지 않는다', async () => {
    await featuresOn([...DEFAULT_ON])
    const { f, actions } = aws()
    expect(await collectCloudMap(f, NOW)).toEqual({ skipped: 'feature-off' })
    await featuresOn([...DEFAULT_ON, 'cloud-map'])
    delete process.env.CLOUD_PROVIDER
    expect(await collectCloudMap(f, NOW)).toEqual({ skipped: 'no-provider' })
    expect(await readCloudMap()).toBeNull()
    expect(actions).toEqual([])
    expect(await prisma.cloudMap.count()).toBe(0)
  })
})
