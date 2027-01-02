// OS 상세 버전과 기록일(docs/flows/eol.md "OS 상세 버전과 기록일", 03-decisions 13-444 · 리뷰 R-414)
import { describe, expect, it } from 'vitest'
import { isCollectedOsDetail, nextOsDetail, normalizeOsDetail, osDetailOfDevice } from './os-detail'

describe('normalizeOsDetail — 입력한 값', () => {
  it('Windows 는 앞부분의 10.0. 을 제외한다 — 수집한 값과 같은 형식', () => {
    expect(normalizeOsDetail('windows', '10.0.26100.10253')).toBe('26100.10253')
    expect(normalizeOsDetail('Windows', ' 26100.10253 ')).toBe('26100.10253')
  })
  it('그 밖의 OS 는 받은 값 그대로, 빈 값은 null', () => {
    expect(normalizeOsDetail('ubuntu', '22.04.5')).toBe('22.04.5')
    expect(normalizeOsDetail('macos', '10.15.3 (19D2064)')).toBe('10.15.3 (19D2064)')
    expect(normalizeOsDetail(null, '10.0.26100.1')).toBe('10.0.26100.1')
    expect(normalizeOsDetail('windows', '  ')).toBeNull()
    expect(normalizeOsDetail('windows', null)).toBeNull()
  })
})

describe('osDetailOfDevice — 매일 수집', () => {
  it('Windows — 10.0. 을 제외하고, 업데이트 번호가 없으면 빌드만', () => {
    expect(osDetailOfDevice('Windows', '10.0.26100.10253')).toBe('26100.10253')
    expect(osDetailOfDevice('Windows', '10.0.26100')).toBe('26100')
  })
  it('표에 없는 Windows 빌드도 상세 버전은 기록한다', () => {
    expect(osDetailOfDevice('Windows', '10.0.99999.1')).toBe('99999.1')
  })
  it('macOS — 받은 값 그대로, Jamf 의 build 는 괄호로 결합', () => {
    expect(osDetailOfDevice('macOS', '14.2.1')).toBe('14.2.1')
    expect(osDetailOfDevice('macOS', '10.15.3', '19D2064')).toBe('10.15.3 (19D2064)')
  })
  it('그 밖의 OS · 값이 없는 기기는 null(기존 값 유지)', () => {
    expect(osDetailOfDevice('iOS', '17.2')).toBeNull()
    expect(osDetailOfDevice('Windows', null)).toBeNull()
    expect(osDetailOfDevice('Windows', 'unknown')).toBeNull()
  })
})

describe('nextOsDetail — 기록일', () => {
  const had = { osDetail: '26100.10011', osDetailAt: '2026-12-01' }
  it('값이 변경되면 오늘', () => {
    expect(nextOsDetail(had, '26100.10253', '2027-01-02')).toEqual({ osDetail: '26100.10253', osDetailAt: '2027-01-02' })
  })
  it('같은 값이면 기록일을 유지한다', () => {
    expect(nextOsDetail(had, '26100.10011', '2027-01-02')).toEqual(had)
  })
  it('값을 지우면 함께 비운다', () => {
    expect(nextOsDetail(had, null, '2027-01-02')).toEqual({ osDetail: null, osDetailAt: null })
  })
})

describe('isCollectedOsDetail — "자동" 태그', () => {
  it('같은 값이면 참, 직접 수정한 값이면 거짓', () => {
    expect(isCollectedOsDetail('26100.10253', '26100.10253')).toBe(true)
    expect(isCollectedOsDetail('26100.9999', '26100.10253')).toBe(false)
    expect(isCollectedOsDetail(null, '26100.10253')).toBe(false)
    expect(isCollectedOsDetail('26100.10253', null)).toBe(false)
  })
  it('Jamf 의 빌드는 수집 상태에 남지 않는다 — 괄호 앞 버전만 비교', () => {
    expect(isCollectedOsDetail('14.2.1 (23C71)', '14.2.1')).toBe(true)
    expect(isCollectedOsDetail('14.2.1 (23C71)', '14.3')).toBe(false)
  })
})
