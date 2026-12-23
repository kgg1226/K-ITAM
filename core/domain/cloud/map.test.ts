import { describe, expect, it } from 'vitest'
import {
  asCloudMapData, buildCloudMap, cidrWithin, INTERNET, ipInCidr, mapEdges, openButUnreachable, parseInternetGatewaysPage, parseMapDbPage,
  parseMapGroupsPage, parseMapInstancesPage, parseMapLoadBalancersPage, parseNatGatewaysPage, parsePeeringsPage, parseRouteTablesPage,
  parseSubnetsPage, parseTargetGroupsPage, parseTargetHealth, parseVpcsPage, type MapRegionRead,
} from './map'

// AWS Query API 응답 예시(공식 문서 응답 예시의 꼴 — EC2 `…Response` · ELB/RDS `…Result`). 값은 모두 지어낸 것(문서용 대역)
const ec2 = (action: string, body: string) => `<?xml version="1.0" encoding="UTF-8"?><${action}Response xmlns="http://ec2.amazonaws.com/doc/2016-11-15/"><requestId>r</requestId>${body}</${action}Response>`
const tag = (name: string) => `<tagSet><item><key>Name</key><value>${name}</value></item><item><key>owner</key><value>x</value></item></tagSet>`
const ARN_LB = 'arn:aws:elasticloadbalancing:ap-northeast-2:111122223333:loadbalancer/app/web-alb/50dc6c495c0c9188'
const ARN_LB2 = 'arn:aws:elasticloadbalancing:ap-northeast-2:111122223333:loadbalancer/net/inner-nlb/60dc6c495c0c9188'
const ARN_TG = 'arn:aws:elasticloadbalancing:ap-northeast-2:111122223333:targetgroup/web-tg/73e2d6bc24d8a067'

const VPCS = ec2('DescribeVpcs', `<vpcSet>
  <item><vpcId>vpc-0a1</vpcId><cidrBlock>10.0.0.0/16</cidrBlock>${tag('운영 VPC')}</item>
  <item><vpcId>vpc-0b2</vpcId><cidrBlock>10.1.0.0/16</cidrBlock></item>
  <item><vpcId>bad</vpcId></item></vpcSet>`)
const SUBNETS = ec2('DescribeSubnets', `<subnetSet>
  <item><subnetId>subnet-0a</subnetId><vpcId>vpc-0a1</vpcId><cidrBlock>10.0.1.0/24</cidrBlock><availabilityZone>ap-northeast-2a</availabilityZone>${tag('공개 a')}</item>
  <item><subnetId>subnet-0c</subnetId><vpcId>vpc-0a1</vpcId><cidrBlock>10.0.3.0/24</cidrBlock><availabilityZone>ap-northeast-2c</availabilityZone></item>
  <item><subnetId>subnet-1a</subnetId><vpcId>vpc-0a1</vpcId><cidrBlock>10.0.11.0/24</cidrBlock><availabilityZone>ap-northeast-2a</availabilityZone></item>
  <item><subnetId>subnet-1c</subnetId><vpcId>vpc-0a1</vpcId><cidrBlock>10.0.13.0/24</cidrBlock><availabilityZone>ap-northeast-2c</availabilityZone></item>
  <item><subnetId>subnet-2a</subnetId><vpcId>vpc-0b2</vpcId><cidrBlock>10.1.1.0/24</cidrBlock><availabilityZone>ap-northeast-2a</availabilityZone></item>
</subnetSet>`)
// subnet-0a 는 공개 표에 직접 연결, subnet-0c 는 연결 없음 → 기본 표(공개). 1a · 1c 는 NAT 로 나가는 비공개 표. vpc-0b2 기본 표는 비공개
const ROUTES = ec2('DescribeRouteTables', `<routeTableSet>
  <item><routeTableId>rtb-1</routeTableId><vpcId>vpc-0a1</vpcId>
    <associationSet><item><main>true</main></item><item><main>false</main><subnetId>subnet-0a</subnetId></item></associationSet>
    <routeSet><item><destinationCidrBlock>10.0.0.0/16</destinationCidrBlock><gatewayId>local</gatewayId></item><item><destinationCidrBlock>0.0.0.0/0</destinationCidrBlock><gatewayId>igw-0a</gatewayId></item></routeSet></item>
  <item><routeTableId>rtb-2</routeTableId><vpcId>vpc-0a1</vpcId>
    <associationSet><item><main>false</main><subnetId>subnet-1a</subnetId></item><item><main>false</main><subnetId>subnet-1c</subnetId></item></associationSet>
    <routeSet><item><destinationCidrBlock>0.0.0.0/0</destinationCidrBlock><natGatewayId>nat-0a</natGatewayId></item></routeSet></item>
  <item><routeTableId>rtb-3</routeTableId><vpcId>vpc-0b2</vpcId>
    <associationSet><item><main>true</main></item></associationSet>
    <routeSet><item><destinationCidrBlock>10.1.0.0/16</destinationCidrBlock><gatewayId>local</gatewayId></item></routeSet></item>
</routeTableSet>`)
const IGWS = ec2('DescribeInternetGateways', `<internetGatewaySet><item><internetGatewayId>igw-0a</internetGatewayId><attachmentSet><item><vpcId>vpc-0a1</vpcId><state>available</state></item></attachmentSet></item></internetGatewaySet>`)
const NATS = ec2('DescribeNatGateways', `<natGatewaySet>
  <item><natGatewayId>nat-0a</natGatewayId><vpcId>vpc-0a1</vpcId><subnetId>subnet-0a</subnetId><state>available</state></item>
  <item><natGatewayId>nat-0d</natGatewayId><vpcId>vpc-0a1</vpcId><subnetId>subnet-0a</subnetId><state>deleted</state></item></natGatewaySet>`)
const PEERS = ec2('DescribeVpcPeeringConnections', `<vpcPeeringConnectionSet>
  <item><vpcPeeringConnectionId>pcx-1</vpcPeeringConnectionId><requesterVpcInfo><vpcId>vpc-0a1</vpcId></requesterVpcInfo><accepterVpcInfo><vpcId>vpc-0b2</vpcId></accepterVpcInfo><status><code>active</code></status></item>
  <item><vpcPeeringConnectionId>pcx-2</vpcPeeringConnectionId><requesterVpcInfo><vpcId>vpc-0a1</vpcId></requesterVpcInfo><accepterVpcInfo><vpcId>vpc-0b2</vpcId></accepterVpcInfo><status><code>rejected</code></status></item>
</vpcPeeringConnectionSet>`)
const inst = (id: string, subnet: string, vpc: string, ip: string, sg: string, extra = '') =>
  `<item><instanceId>${id}</instanceId><instanceState><name>running</name></instanceState><subnetId>${subnet}</subnetId><vpcId>${vpc}</vpcId><privateIpAddress>${ip}</privateIpAddress>${extra}<groupSet><item><groupId>${sg}</groupId></item></groupSet>${tag(`srv-${id}`)}</item>`
const INSTANCES = ec2('DescribeInstances', `<reservationSet><item><instancesSet>
  ${inst('i-0b01', 'subnet-0a', 'vpc-0a1', '10.0.1.10', 'sg-0ba5', '<ipAddress>203.0.113.10</ipAddress>')}
  ${inst('i-0e01', 'subnet-1a', 'vpc-0a1', '10.0.11.11', 'sg-0eb')}
  ${inst('i-0e02', 'subnet-1c', 'vpc-0a1', '10.0.13.12', 'sg-0eb')}
  ${inst('i-0a01', 'subnet-1a', 'vpc-0a1', '10.0.11.21', 'sg-0a99')}
  ${inst('i-0ba7c', 'subnet-2a', 'vpc-0b2', '10.1.1.5', 'sg-0ba7')}
  ${inst('i-0f00', 'subnet-1a', 'vpc-0a1', '10.0.11.99', 'sg-0a11')}
  <item><instanceId>i-0dead</instanceId><instanceState><name>terminated</name></instanceState></item>
  <item><instanceId>i-0f1a</instanceId><instanceState><name>stopped</name></instanceState></item>
</instancesSet></item></reservationSet>`)
const perm = (proto: string, from: string, to: string, src: string) => `<item><ipProtocol>${proto}</ipProtocol><fromPort>${from}</fromPort><toPort>${to}</toPort>${src}</item>`
const sgRef = (g: string) => `<groups><item><groupId>${g}</groupId></item></groups>`
const cidrSrc = (c: string) => `<ipRanges><item><cidrIp>${c}</cidrIp></item></ipRanges>`
const grp = (id: string, vpc: string, perms: string) => `<item><groupId>${id}</groupId><vpcId>${vpc}</vpcId><groupName>${id}-name</groupName><ipPermissions>${perms}</ipPermissions></item>`
const GROUPS = ec2('DescribeSecurityGroups', `<securityGroupInfo>
  ${grp('sg-0a1b', 'vpc-0a1', perm('tcp', '443', '443', cidrSrc('0.0.0.0/0')))}
  ${grp('sg-0ba5', 'vpc-0a1', perm('tcp', '22', '22', cidrSrc('0.0.0.0/0')))}
  ${grp('sg-0eb', 'vpc-0a1', perm('tcp', '8080', '8080', sgRef('sg-0a1b')) + perm('tcp', '22', '22', sgRef('sg-0ba5')))}
  ${grp('sg-0a99', 'vpc-0a1', perm('tcp', '9000', '9000', sgRef('sg-0eb')))}
  ${grp('sg-0db', 'vpc-0a1', perm('tcp', '5432', '5432', sgRef('sg-0a99')) + perm('tcp', '5432', '5432', cidrSrc('10.1.0.0/16')))}
  ${grp('sg-0ba7', 'vpc-0b2', perm('-1', '', '', cidrSrc('10.0.11.0/24')))}
  ${grp('sg-0a11', 'vpc-0a1', perm('-1', '', '', cidrSrc('0.0.0.0/0')))}
  ${grp('sg-0e1b', 'vpc-0a1', perm('icmp', '-1', '-1', sgRef('sg-0a99')))}
</securityGroupInfo>`)
const elb = (body: string) => `<DescribeLoadBalancersResponse xmlns="http://elasticloadbalancing.amazonaws.com/doc/2015-12-01/"><DescribeLoadBalancersResult>${body}</DescribeLoadBalancersResult><ResponseMetadata><RequestId>r</RequestId></ResponseMetadata></DescribeLoadBalancersResponse>`
const LBS = elb(`<LoadBalancers>
  <member><LoadBalancerArn>${ARN_LB}</LoadBalancerArn><LoadBalancerName>web-alb</LoadBalancerName><Scheme>internet-facing</Scheme><VpcId>vpc-0a1</VpcId>
    <AvailabilityZones><member><SubnetId>subnet-0a</SubnetId><ZoneName>ap-northeast-2a</ZoneName></member><member><SubnetId>subnet-0c</SubnetId><ZoneName>ap-northeast-2c</ZoneName></member></AvailabilityZones>
    <SecurityGroups><member>sg-0a1b</member></SecurityGroups></member>
  <member><LoadBalancerArn>${ARN_LB2}</LoadBalancerArn><LoadBalancerName>inner-nlb</LoadBalancerName><Scheme>internal</Scheme><VpcId>vpc-0a1</VpcId>
    <AvailabilityZones><member><SubnetId>subnet-1a</SubnetId></member></AvailabilityZones><SecurityGroups><member>sg-0e1b</member></SecurityGroups></member>
</LoadBalancers>`)
const TGS = `<DescribeTargetGroupsResponse><DescribeTargetGroupsResult><TargetGroups>
  <member><TargetGroupArn>${ARN_TG}</TargetGroupArn><TargetType>instance</TargetType><LoadBalancerArns><member>${ARN_LB}</member></LoadBalancerArns></member>
</TargetGroups></DescribeTargetGroupsResult></DescribeTargetGroupsResponse>`
const HEALTH = `<DescribeTargetHealthResponse><DescribeTargetHealthResult><TargetHealthDescriptions>
  <member><Target><Id>i-0e01</Id><Port>8080</Port></Target><TargetHealth><State>healthy</State></TargetHealth></member>
  <member><Target><Id>i-0e02</Id><Port>8080</Port></Target><TargetHealth><State>unhealthy</State></TargetHealth></member>
</TargetHealthDescriptions></DescribeTargetHealthResult></DescribeTargetHealthResponse>`
const DBS = `<DescribeDBInstancesResponse><DescribeDBInstancesResult><DBInstances>
  <DBInstance><DBInstanceIdentifier>ledger-db</DBInstanceIdentifier><DBInstanceArn>arn:aws:rds:ap-northeast-2:111122223333:db:ledger-db</DBInstanceArn><PubliclyAccessible>false</PubliclyAccessible>
    <DBSubnetGroup><VpcId>vpc-0a1</VpcId><Subnets><Subnet><SubnetIdentifier>subnet-1a</SubnetIdentifier></Subnet><Subnet><SubnetIdentifier>subnet-1c</SubnetIdentifier></Subnet></Subnets></DBSubnetGroup>
    <VpcSecurityGroups><VpcSecurityGroupMembership><VpcSecurityGroupId>sg-0db</VpcSecurityGroupId></VpcSecurityGroupMembership></VpcSecurityGroups></DBInstance>
</DBInstances></DescribeDBInstancesResult></DescribeDBInstancesResponse>`

const REGION = 'ap-northeast-2'
function read(over: Partial<MapRegionRead> = {}): MapRegionRead {
  return {
    region: REGION,
    vpcs: parseVpcsPage(VPCS, REGION).items,
    subnets: parseSubnetsPage(SUBNETS).items,
    routeTables: parseRouteTablesPage(ROUTES).items,
    gateways: [...parseInternetGatewaysPage(IGWS).items, ...parseNatGatewaysPage(NATS).items],
    peerings: parsePeeringsPage(PEERS).items,
    servers: parseMapInstancesPage(INSTANCES).items,
    groups: parseMapGroupsPage(GROUPS).items,
    lbs: parseMapLoadBalancersPage(LBS).items,
    targetGroups: parseTargetGroupsPage(TGS).items.map((tg) => ({ tg, instanceIds: parseTargetHealth(HEALTH) })),
    dbs: parseMapDbPage(DBS).items,
    ...over,
  }
}
const RESOURCES = [
  { resourceId: 'i-0e01', resourceType: 'ec2:instance' },
  { resourceId: 'vpce-0a', resourceType: 'ec2:vpc-endpoint' },
  { resourceId: 'cluster-a', resourceType: 'rds:cluster' },
  { resourceId: 'web-alb', resourceType: 'elasticloadbalancing:loadbalancer/app' },
  { resourceId: 'ledger-db', resourceType: 'rds:db' },
  { resourceId: 'bucket-a', resourceType: 's3:bucket' },
]

describe('클라우드 구성도 — 응답 읽기(03-flows 43)', () => {
  it('VPC · 서브넷 · 이름 태그 하나만 · 잘못된 ID 는 센다', () => {
    const v = parseVpcsPage(VPCS, REGION)
    expect(v.items).toEqual([
      { id: 'vpc-0a1', region: REGION, cidr: '10.0.0.0/16', name: '운영 VPC' },
      { id: 'vpc-0b2', region: REGION, cidr: '10.1.0.0/16', name: null },
    ])
    expect(v.bad).toBe(1)
    expect(parseSubnetsPage(SUBNETS).items).toHaveLength(5)
  })

  it('공개 서브넷 — 직접 연결된 표 · 없으면 기본 표 · NAT 경로는 비공개', () => {
    const { map } = buildCloudMap([read()], [])
    expect(map.subnets.filter((s) => s.public).map((s) => s.id).sort()).toEqual(['subnet-0a', 'subnet-0c'])
  })

  it('지운 NAT · 끝난 피어링 · 종료한 서버는 담지 않는다. 위치 없는 서버는 넣지 못한 자원(NO_PLACE)', () => {
    const { map, unplaced } = buildCloudMap([read()], [])
    expect(map.gateways.map((g) => g.id)).toEqual(['igw-0a', 'nat-0a'])
    expect(map.peerings.map((p) => p.id)).toEqual(['pcx-1'])
    expect(map.servers.map((s) => s.id).sort()).toEqual(['i-0a01', 'i-0b01', 'i-0ba7c', 'i-0e01', 'i-0e02', 'i-0f00'])
    expect(unplaced).toEqual([{ id: 'i-0f1a', type: 'ec2:instance', reason: 'NO_PLACE' }])
  })

  it('로드 밸런서 대상 — 대상 그룹의 등록 서버(상태와 관계없이)', () => {
    const { map } = buildCloudMap([read()], [])
    expect(map.lbs.find((l) => l.id === '50dc6c495c0c9188')!.targetIds).toEqual(['i-0e01', 'i-0e02'])
    expect(map.lbs.find((l) => l.id === '60dc6c495c0c9188')!.targetIds).toEqual([])
  })

  it('저장분 꼴 확인 — 맞으면 그대로, 틀리면 null', () => {
    const { map } = buildCloudMap([read()], [])
    expect(asCloudMapData(JSON.parse(JSON.stringify(map)))).toEqual(map)
    expect(asCloudMapData({ ...map, v: 2 })).toBeNull()
    expect(asCloudMapData({ ...map, servers: [{ id: 1 }] })).toBeNull()
  })
})

describe('클라우드 구성도 — 화살표는 응답에서 직접 계산한 값과 같다(13-350 ④ 가)', () => {
  const { map } = buildCloudMap([read()], [])
  const edges = mapEdges(map)
  const pairs = edges.map((e) => `${e.from}>${e.to}:${e.ports.join(',')}`)

  it('모든 화살표', () => {
    // 손으로 센 기대값 — 규칙 하나하나
    expect(pairs).toEqual([
      '50dc6c495c0c9188>i-0e01:8080', // sg-0eb ← sg-0a1b(로드 밸런서), 대상 그룹도 같은 화살표로 합침
      '50dc6c495c0c9188>i-0e02:8080',
      '60dc6c495c0c9188>i-0ba7c:*', // 10.0.11.0/24 규칙 — 내부 로드 밸런서의 서브넷(subnet-1a)이 그 대역 안
      'i-0a01>60dc6c495c0c9188:', // sg-0e1b ← sg-0a99 ICMP — 포트 없는 규칙도 화살표
      'i-0a01>i-0ba7c:*', // sg-0ba7 전체 포트 ← 10.0.11.0/24(app1 의 사설 IP)
      'i-0a01>ledger-db:5432', // sg-0db ← sg-0a99
      'i-0b01>i-0e01:22', 'i-0b01>i-0e02:22', // sg-0eb ← sg-0ba5
      'i-0ba7c>ledger-db:5432', // sg-0db ← 10.1.0.0/16(batch 의 사설 IP, 피어링 VPC)
      'i-0e01>i-0a01:9000', 'i-0e01>i-0ba7c:*', // web1 은 10.0.11.11 이라 batch 대역 규칙에도 든다
      'i-0e02>i-0a01:9000',
      'i-0f00>i-0ba7c:*', // 10.0.11.99 도 10.0.11.0/24 안
      'internet>50dc6c495c0c9188:443', // 인터넷 연결 로드 밸런서
      'internet>i-0b01:22', // 공인 IP · 공개 서브넷
      'ledger-db>i-0ba7c:*', // DB 서브넷 하나(subnet-1a)가 10.0.11.0/24 안 — 허용된 방향은 서브넷 하나라도 들면 그린다
    ])
  })

  it('모든 주소 허용이지만 인터넷에서 닿지 않으면 화살표 없이 표시만', () => {
    expect(pairs.some((p) => p.startsWith(`${INTERNET}>i-0f00`))).toBe(false)
    expect([...openButUnreachable(map)]).toEqual(['i-0f00'])
  })

  it('같은 저장분이면 늘 같은 순서', () => {
    expect(mapEdges(JSON.parse(JSON.stringify(map)))).toEqual(edges)
  })
})

describe('클라우드 구성도 — 넣지 못한 자원(13-350 ④ 나)', () => {
  it('그리지 않는 종류는 그날 자원 목록에서 빠짐없이', () => {
    const { unplaced } = buildCloudMap([read()], RESOURCES)
    expect(unplaced.filter((u) => u.reason === 'UNSUPPORTED')).toEqual([
      { id: 'vpce-0a', type: 'ec2:vpc-endpoint', reason: 'UNSUPPORTED' },
      { id: 'cluster-a', type: 'rds:cluster', reason: 'UNSUPPORTED' },
    ].sort((a, b) => a.type.localeCompare(b.type)))
  })

  it('로드 밸런서 · DB 권한이 없으면 그 종류의 자원 모두 DENIED, 나머지는 그린다', () => {
    const { map, unplaced } = buildCloudMap([read({ lbs: null, targetGroups: null, dbs: null })], RESOURCES)
    expect(map.lbs).toEqual([])
    expect(map.dbs).toEqual([])
    expect(map.servers.length).toBe(6)
    expect(unplaced.filter((u) => u.reason === 'DENIED').map((u) => u.id).sort()).toEqual(['ledger-db', 'web-alb'])
  })
})

describe('주소 대역', () => {
  it('ipInCidr · cidrWithin', () => {
    expect(ipInCidr('10.0.11.11', '10.0.11.0/24')).toBe(true)
    expect(ipInCidr('10.0.12.1', '10.0.11.0/24')).toBe(false)
    expect(ipInCidr('10.0.0.1', '0.0.0.0/0')).toBe(true)
    expect(cidrWithin('10.0.1.0/24', '10.0.0.0/16')).toBe(true)
    expect(cidrWithin('10.0.0.0/16', '10.0.1.0/24')).toBe(false)
    expect(cidrWithin('::/0', '10.0.0.0/8')).toBe(false)
  })
})
