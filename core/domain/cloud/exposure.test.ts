import { describe, expect, it } from 'vitest'
import {
  isWide, judgeExposure, mergePorts, parseDbInstancesPage, parseGroupsPage, parseInstancesPage, parseLoadBalancersPage, portOf, portsText,
} from './exposure'
import { CloudParseError } from './parse'

// 응답 꼴은 AWS API 참조 문서의 예시를 줄인 것 — 값은 문서용 대역(203.0.113.x · 198.51.100.x)과 지어낸 ID
const INSTANCES = `<?xml version="1.0" encoding="UTF-8"?>
<DescribeInstancesResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">
  <requestId>8f7724cf-496f-496e-8fe3-example</requestId>
  <reservationSet>
    <item>
      <reservationId>r-1234567890abcdef0</reservationId>
      <instancesSet>
        <item>
          <instanceId>i-0a1b2c3d4e5f60001</instanceId>
          <ipAddress>203.0.113.10</ipAddress>
          <groupSet><item><groupId>sg-0aaa</groupId><groupName>web</groupName></item></groupSet>
          <networkInterfaceSet><item>
            <association><publicIp>203.0.113.10</publicIp></association>
            <groupSet><item><groupId>sg-0bbb</groupId></item></groupSet>
          </item></networkInterfaceSet>
        </item>
        <item>
          <instanceId>i-0a1b2c3d4e5f60002</instanceId>
          <groupSet><item><groupId>sg-0aaa</groupId></item></groupSet>
        </item>
        <item><instanceId>bad</instanceId></item>
      </instancesSet>
    </item>
  </reservationSet>
  <nextToken>tok-2</nextToken>
</DescribeInstancesResponse>`

const GROUPS = `<DescribeSecurityGroupsResponse xmlns="http://ec2.amazonaws.com/doc/2016-11-15/">
  <securityGroupInfo>
    <item>
      <groupId>sg-0aaa</groupId>
      <ipPermissions>
        <item><ipProtocol>tcp</ipProtocol><fromPort>443</fromPort><toPort>443</toPort>
          <ipRanges><item><cidrIp>0.0.0.0/0</cidrIp></item></ipRanges></item>
        <item><ipProtocol>tcp</ipProtocol><fromPort>22</fromPort><toPort>22</toPort>
          <ipv6Ranges><item><cidrIpv6>::/0</cidrIpv6></item></ipv6Ranges></item>
        <item><ipProtocol>tcp</ipProtocol><fromPort>8080</fromPort><toPort>8080</toPort>
          <ipRanges><item><cidrIp>198.51.100.0/24</cidrIp></item></ipRanges></item>
        <item><ipProtocol>icmp</ipProtocol><fromPort>-1</fromPort><toPort>-1</toPort>
          <ipRanges><item><cidrIp>0.0.0.0/0</cidrIp></item></ipRanges></item>
      </ipPermissions>
    </item>
    <item><groupId>sg-0bbb</groupId><ipPermissions/></item>
    <item><groupId>sg-0ccc</groupId><ipPermissions>
      <item><ipProtocol>tcp</ipProtocol><fromPort>5432</fromPort><toPort>5432</toPort>
        <ipRanges><item><cidrIp>10.0.0.0/8</cidrIp></item></ipRanges></item></ipPermissions></item>
  </securityGroupInfo>
</DescribeSecurityGroupsResponse>`

const LBS = `<DescribeLoadBalancersResponse xmlns="http://elasticloadbalancing.amazonaws.com/doc/2015-12-01/">
  <DescribeLoadBalancersResult>
    <LoadBalancers>
      <member>
        <LoadBalancerArn>arn:aws:elasticloadbalancing:ap-northeast-2:123456789012:loadbalancer/app/web-lb/50dc6c495c0c9188</LoadBalancerArn>
        <Scheme>internet-facing</Scheme>
        <DNSName>web-lb-1234567890.ap-northeast-2.elb.amazonaws.com</DNSName>
        <SecurityGroups><member>sg-0aaa</member></SecurityGroups>
      </member>
      <member>
        <LoadBalancerArn>arn:aws:elasticloadbalancing:ap-northeast-2:123456789012:loadbalancer/net/inner/6d0ecf831eec9f09</LoadBalancerArn>
        <Scheme>internal</Scheme>
      </member>
    </LoadBalancers>
    <NextMarker>m-2</NextMarker>
  </DescribeLoadBalancersResult>
</DescribeLoadBalancersResponse>`

const DBS = `<DescribeDBInstancesResponse xmlns="http://rds.amazonaws.com/doc/2014-10-31/">
  <DescribeDBInstancesResult>
    <DBInstances>
      <DBInstance>
        <DBInstanceIdentifier>customer-db</DBInstanceIdentifier>
        <DBInstanceArn>arn:aws:rds:ap-northeast-2:123456789012:db:customer-db</DBInstanceArn>
        <PubliclyAccessible>true</PubliclyAccessible>
        <Endpoint><Address>customer-db.example.ap-northeast-2.rds.amazonaws.com</Address><Port>5432</Port></Endpoint>
        <VpcSecurityGroups><VpcSecurityGroupMembership><VpcSecurityGroupId>sg-0ccc</VpcSecurityGroupId><Status>active</Status></VpcSecurityGroupMembership></VpcSecurityGroups>
      </DBInstance>
    </DBInstances>
  </DescribeDBInstancesResult>
</DescribeDBInstancesResponse>`

describe('외부 공개 판정 — 응답 읽기(리뷰 R-271)', () => {
  it('EC2 인스턴스 — 공인 IP(인터페이스 연결 포함) · 보안그룹 · 다음 쪽', () => {
    const p = parseInstancesPage(INSTANCES)
    expect(p.items).toEqual([
      { resourceId: 'i-0a1b2c3d4e5f60001', publicIps: ['203.0.113.10'], groupIds: ['sg-0aaa', 'sg-0bbb'] },
      { resourceId: 'i-0a1b2c3d4e5f60002', publicIps: [], groupIds: ['sg-0aaa'] },
    ])
    expect(p.bad).toBe(1)
    expect(p.next).toBe('tok-2')
  })

  it('보안그룹 — 모든 주소 규칙의 포트만(ICMP · 좁힌 규칙은 뺀다)', () => {
    const p = parseGroupsPage(GROUPS)
    expect(p.groups.get('sg-0aaa')).toEqual(['443', '22'])
    expect(p.groups.get('sg-0bbb')).toEqual([])
    expect(p.groups.get('sg-0ccc')).toEqual([])
    expect(p.next).toBeNull()
  })

  it('로드 밸런서 · RDS', () => {
    const l = parseLoadBalancersPage(LBS)
    expect(l.items.map((x) => [x.resourceId, x.internet, x.groupIds])).toEqual([
      ['50dc6c495c0c9188', true, ['sg-0aaa']], ['6d0ecf831eec9f09', false, []],
    ])
    expect(l.next).toBe('m-2')
    const d = parseDbInstancesPage(DBS)
    expect(d.items).toEqual([{ resourceId: 'customer-db', publiclyAccessible: true, address: 'customer-db.example.ap-northeast-2.rds.amazonaws.com', groupIds: ['sg-0ccc'] }])
    expect(d.next).toBeNull()
  })

  it('XML 이 아니거나 오류 응답이면 PARSE', () => {
    expect(() => parseInstancesPage('{"x":1}')).toThrow(CloudParseError)
    expect(() => parseInstancesPage('<Response><Errors><Error><Code>UnauthorizedOperation</Code></Error></Errors></Response>')).toThrow(CloudParseError)
  })
})

describe('외부 공개 판정 — 규칙(03-flows 42)', () => {
  it('포트 글자 · 합치기 · 주황', () => {
    expect(portOf('-1', null, null)).toBe('*')
    expect(portOf('tcp', '0', '65535')).toBe('*')
    expect(portOf('tcp', '8000', '8100')).toBe('8000-8100')
    expect(portOf('icmp', '-1', '-1')).toBeNull()
    expect(mergePorts([['443', '22'], ['22', '8000-8100']])).toEqual(['22', '443', '8000-8100'])
    expect(mergePorts([['443'], ['*']])).toEqual(['*'])
    expect(isWide(['443'])).toBe(false)
    expect(isWide(['443', '3300-3310'])).toBe(true)
    expect(isWide(['*'])).toBe(true)
    expect(portsText(['*'], '모든 포트')).toBe('모든 포트')
  })

  it('EC2 — 공인 IP + 모든 주소 규칙이면 외부 공개, 공인 IP 만이면 근거 줄만, 공인 IP 가 없으면 줄 없음', () => {
    const groups = parseGroupsPage(GROUPS).groups
    const instances = parseInstancesPage(INSTANCES).items
    const rows = judgeExposure({
      instances: [...instances, { resourceId: 'i-0a1b2c3d4e5f60003', publicIps: ['198.51.100.7'], groupIds: ['sg-0ccc'] }],
      loadBalancers: parseLoadBalancersPage(LBS).items,
      databases: parseDbInstancesPage(DBS).items,
      groups,
    })
    expect(rows).toEqual([
      { resourceId: 'i-0a1b2c3d4e5f60001', kind: 'EC2', address: '203.0.113.10', openPorts: ['22', '443'], exposed: true, wide: true },
      { resourceId: 'i-0a1b2c3d4e5f60003', kind: 'EC2', address: '198.51.100.7', openPorts: [], exposed: false, wide: false },
      { resourceId: '50dc6c495c0c9188', kind: 'LB', address: 'web-lb-1234567890.ap-northeast-2.elb.amazonaws.com', openPorts: ['22', '443'], exposed: true, wide: true },
      { resourceId: 'customer-db', kind: 'RDS', address: 'customer-db.example.ap-northeast-2.rds.amazonaws.com', openPorts: [], exposed: false, wide: false },
    ])
  })

  it('보안그룹 없는 인터넷 로드 밸런서도 외부 공개(포트 정보 없음)', () => {
    const rows = judgeExposure({ instances: [], databases: [], groups: new Map(), loadBalancers: [{ resourceId: 'abc', internet: true, dns: null, groupIds: [] }] })
    expect(rows).toEqual([{ resourceId: 'abc', kind: 'LB', address: null, openPorts: [], exposed: true, wide: false }])
  })
})
