// 클라우드 자원 목록 응답 읽기 · 대조(03-decisions 13-280 · 리뷰 R-233). 계정 번호 · 자원 ID 는 지어낸 값이다.
import { describe, expect, it } from 'vitest'
import { CloudParseError, cloudAssetName, cloudProviderOf, cloudTypeWord, isAwsRegion, isRoleArn, matchCloud, parseAwsPage, resourceIdOf } from './parse'

describe('resourceIdOf — ARN 의 마지막 칸', () => {
  it.each([
    ['arn:aws:ec2:ap-northeast-2:111122223333:instance/i-0a1b2c3d4e5f', 'i-0a1b2c3d4e5f'],
    ['arn:aws:rds:ap-northeast-2:111122223333:db:orders-prod', 'orders-prod'],
    ['arn:aws:s3:::logs-archive-2025', 'logs-archive-2025'],
    ['arn:aws:iam::111122223333:role/service/app-role', 'app-role'],
  ])('%s → %s', (arn, id) => expect(resourceIdOf(arn)).toBe(id))
  it.each([[null], [''], ['not-an-arn'], ['arn:aws:s3:::']])('읽지 못하면 null — %s', (v) => expect(resourceIdOf(v)).toBeNull())
})

describe('parseAwsPage — Resource Explorer ListResources', () => {
  it('자원 · 태그 · 다음 쪽, 읽지 못한 자원은 건수만', () => {
    const r = parseAwsPage({
      Resources: [
        { Arn: 'arn:aws:ec2:ap-northeast-2:111122223333:instance/i-09f8e7d6c5b4', ResourceType: 'ec2:instance', Region: 'ap-northeast-2', OwningAccountId: '111122223333',
          Properties: [{ Name: 'tags', Data: [{ Key: 'Name', Value: '검증 서버' }, { Key: 'env', Value: '개발' }] }] },
        { Arn: 'arn:aws:s3:::analytics-raw', ResourceType: 's3:bucket', Region: 'global', OwningAccountId: '111122223333' },
        { Arn: 'broken' },
      ],
      NextToken: 'p2',
    })
    expect(r.bad).toBe(1)
    expect(r.next).toBe('p2')
    expect(r.items).toEqual([
      { resourceId: 'i-09f8e7d6c5b4', arn: 'arn:aws:ec2:ap-northeast-2:111122223333:instance/i-09f8e7d6c5b4', resourceType: 'ec2:instance', region: 'ap-northeast-2', accountId: '111122223333', tags: { Name: '검증 서버', env: '개발' } },
      { resourceId: 'analytics-raw', arn: 'arn:aws:s3:::analytics-raw', resourceType: 's3:bucket', region: 'global', accountId: '111122223333', tags: {} },
    ])
  })
  it('모양이 다르면 PARSE', () => {
    expect(() => parseAwsPage({ Items: [] })).toThrow(CloudParseError)
    expect(() => parseAwsPage(null)).toThrow(CloudParseError)
  })
})

describe('matchCloud — 새로 생김 · 목록에 없음 · 그대로 · 오류', () => {
  it('자원 ID 로 맞추고, 같은 ID 를 둘 이상의 자산이 가지면 그 자산들은 오류로만 센다', () => {
    const m = matchCloud(
      [{ resourceId: 'i-1' }, { resourceId: 'i-2' }, { resourceId: 'b-new' }, { resourceId: 'dup' }],
      [{ assetId: 'a1', resourceId: 'i-1' }, { assetId: 'a2', resourceId: 'gone' }, { assetId: 'a3', resourceId: 'dup' }, { assetId: 'a4', resourceId: 'dup' }, { assetId: 'a5', resourceId: 'i-2' }],
    )
    expect(m).toEqual({ added: ['b-new'], missing: ['a2'], same: 2, duplicated: 2 })
  })
})

describe('설정 값 · 화면 글', () => {
  it('공급자 · 리전 · 역할 ARN 꼴', () => {
    expect([cloudProviderOf('aws'), cloudProviderOf(' AWS '), cloudProviderOf('gcp'), cloudProviderOf('')]).toEqual(['AWS', 'AWS', null, null])
    expect([isAwsRegion('ap-northeast-2'), isAwsRegion('us-gov-west-1'), isAwsRegion('evil.example.com/'), isAwsRegion('')]).toEqual([true, true, false, false])
    expect([isRoleArn('arn:aws:iam::111122223333:role/kitam-read'), isRoleArn('arn:aws:iam::1:role/x'), isRoleArn('kitam-read')]).toEqual([true, false, false])
  })
  it('자원 종류 말 · 이름', () => {
    expect([cloudTypeWord('ec2:instance'), cloudTypeWord('s3:bucket'), cloudTypeWord('sqs:queue')]).toEqual(['서버', '저장소', 'sqs:queue'])
    // 로드 밸런서는 종류(/app · /net · /gwy)와 관계없이 "로드 밸런서"(리뷰 R-404)
    expect(['elasticloadbalancing:loadbalancer', 'elasticloadbalancing:loadbalancer/app', 'elasticloadbalancing:loadbalancer/net', 'elasticloadbalancing:loadbalancer/gwy']
      .map(cloudTypeWord)).toEqual(['로드 밸런서', '로드 밸런서', '로드 밸런서', '로드 밸런서'])
    expect(cloudTypeWord('elasticloadbalancing:targetgroup')).toBe('elasticloadbalancing:targetgroup')
    expect([cloudAssetName({ resourceId: 'i-1', tags: { Name: '주문 DB' } }), cloudAssetName({ resourceId: 'i-1', tags: {} })]).toEqual(['주문 DB', 'i-1'])
  })
})
