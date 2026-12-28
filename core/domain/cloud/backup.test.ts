import { describe, expect, it } from 'vitest'
import { parseBackupPage } from './backup'
import { CloudParseError } from './parse'

describe('AWS Backup 보호 자원 한 쪽(리뷰 R-291)', () => {
  it('ARN · 초 단위 시각(소수 밀리초)을 읽고 다음 쪽 표시를 돌려준다', () => {
    const p = parseBackupPage({
      Results: [{ ResourceArn: 'arn:aws:ec2:ap-northeast-2:111122223333:instance/i-0aa', LastBackupTime: 1516925490.087, ResourceType: 'EC2' }],
      NextToken: 'n2',
    })
    expect(p.items).toEqual([{ arn: 'arn:aws:ec2:ap-northeast-2:111122223333:instance/i-0aa', lastBackupAt: new Date('2018-01-26T00:11:30.087Z') }])
    expect(p.next).toBe('n2')
    expect(p.bad).toBe(0)
  })
  it('ARN · 시각을 읽지 못한 줄은 건너뛰고 센다. Results 가 없으면 빈 쪽', () => {
    expect(parseBackupPage({ Results: [{ ResourceArn: 'x', LastBackupTime: 1 }, { ResourceArn: 'arn:aws:s3:::b', LastBackupTime: 'a' }, null] }))
      .toEqual({ items: [], bad: 3, next: null })
    expect(parseBackupPage({})).toEqual({ items: [], bad: 0, next: null })
  })
  it('꼴이 틀린 본문은 PARSE', () => {
    expect(() => parseBackupPage(null)).toThrow(CloudParseError)
    expect(() => parseBackupPage({ Results: {} })).toThrow(CloudParseError)
  })
})
