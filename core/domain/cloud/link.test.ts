import { describe, expect, it } from 'vitest'
import { dismissKey, linkCandidates, linkFits, type LinkAsset, type LinkResource } from './link'

const res = (resourceId: string, name: string, over: Partial<LinkResource> = {}): LinkResource =>
  ({ resourceId, name, region: 'ap-northeast-2', accountId: '111122223333', ...over })
const asset = (assetId: string, name: string, over: Partial<LinkAsset> = {}): LinkAsset =>
  ({ assetId, name, region: '', account: '', provider: '', ...over })

describe('연결 후보 판정(03-flows 31 · 13-313)', () => {
  it('이름이 같고 리전 · 계정 · 제공자가 비었으면 짝이다', () => {
    expect(linkFits(res('i-1', 'web-01'), asset('a', 'web-01'), 'AWS')).toBe(true)
  })

  it('앞뒤 공백은 무시하고 대소문자는 구별한다', () => {
    expect(linkFits(res('i-1', ' web-01 '), asset('a', 'web-01  '), 'AWS')).toBe(true)
    expect(linkFits(res('i-1', 'Web-01'), asset('a', 'web-01'), 'AWS')).toBe(false)
  })

  it('리전 · 계정 · 제공자가 적혀 있으면 같아야 한다', () => {
    expect(linkFits(res('i-1', 'web-01'), asset('a', 'web-01', { region: 'ap-northeast-2', account: '111122223333', provider: 'AWS' }), 'AWS')).toBe(true)
    expect(linkFits(res('i-1', 'web-01'), asset('a', 'web-01', { region: 'us-east-1' }), 'AWS')).toBe(false)
    expect(linkFits(res('i-1', 'web-01'), asset('a', 'web-01', { account: '999988887777' }), 'AWS')).toBe(false)
    expect(linkFits(res('i-1', 'web-01'), asset('a', 'web-01', { provider: 'GCP' }), 'AWS')).toBe(false)
  })

  it('이름 태그가 없는 자원은 후보를 찾지 않는다', () => {
    expect(linkFits(res('i-1', ''), asset('a', ''), 'AWS')).toBe(false)
    expect(linkCandidates([res('i-1', '')], [asset('a', '')], 'AWS').size).toBe(0)
  })

  it('하나면 연결 후보, 둘 이상이면 이름 같은 자산 n건', () => {
    const m = linkCandidates(
      [res('i-1', 'web-01'), res('i-2', 'api'), res('i-3', 'batch-07')],
      [asset('a1', 'web-01'), asset('a2', 'api'), asset('a3', 'api'), asset('a4', 'other')],
      'AWS',
    )
    expect(m.get('i-1')).toEqual({ kind: 'one', assetId: 'a1' })
    expect(m.get('i-2')).toEqual({ kind: 'many', count: 2 })
    expect(m.has('i-3')).toBe(false)
  })

  it('조건이 어긋나는 자산은 이름 같은 자산 수에 세지 않는다', () => {
    const m = linkCandidates([res('i-2', 'api')], [asset('a2', 'api'), asset('a3', 'api', { region: 'us-east-1' })], 'AWS')
    expect(m.get('i-2')).toEqual({ kind: 'one', assetId: 'a2' })
  })

  it('한 자산이 두 자원의 후보가 되면 둘 다 보이지 않는다', () => {
    const m = linkCandidates([res('i-1', 'web-01'), res('i-9', 'web-01', { region: 'ap-northeast-2' })], [asset('a1', 'web-01')], 'AWS')
    expect(m.size).toBe(0)
  })

  it('"다른 자원" 으로 뺀 짝은 다시 후보가 되지 않는다', () => {
    const m = linkCandidates([res('i-1', 'web-01')], [asset('a1', 'web-01')], 'AWS', new Set([dismissKey('i-1', 'a1')]))
    expect(m.size).toBe(0)
  })

  it('뺀 짝 뒤에 남은 자산이 하나면 그것이 후보다', () => {
    const m = linkCandidates([res('i-2', 'api')], [asset('a2', 'api'), asset('a3', 'api')], 'AWS', new Set([dismissKey('i-2', 'a2')]))
    expect(m.get('i-2')).toEqual({ kind: 'one', assetId: 'a3' })
  })
})
