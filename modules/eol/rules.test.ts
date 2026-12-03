import { describe, expect, it } from 'vitest'
import { decide, parseMaxOs, pickEol } from './rules'
import { ko } from './locales/ko'

const T = '2026-11-06'

describe('decide', () => {
  it('종료일이 미수집이면 조치 없음 — 모르는 것을 종료로 보지 않는다', () => {
    expect(decide({ eolDate: null, maxOsEolDate: null, modelKnown: false }, T)).toBe('NONE')
  })

  it('아직 지원 중이면 조치 없음', () => {
    expect(decide({ eolDate: '2029-10-09', maxOsEolDate: null, modelKnown: false }, T)).toBe('NONE')
  })

  it('종료일이 오늘이면 종료로 본다 — 그날부터 패치가 오지 않는다', () => {
    expect(decide({ eolDate: T, maxOsEolDate: null, modelKnown: false }, T)).toBe('HOLD')
  })

  it('모델이 hw_support 에 없으면 보류 — 등록을 안 했다고 예산을 잡지 않는다', () => {
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: null, modelKnown: false }, T)).toBe('HOLD')
  })

  it('상위 OS 가 지원 중이면 업그레이드', () => {
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: '2029-10-09', modelKnown: true }, T))
      .toBe('UPGRADE')
  })

  it('상위 OS 도 끝났으면 교체', () => {
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: '2026-01-01', modelKnown: true }, T))
      .toBe('REPLACE')
  })

  it('상위 OS 의 종료일이 미수집이면 업그레이드로 본다 — 수집 공백으로 교체 예산을 잡지 않는다', () => {
    expect(decide({ eolDate: '2025-10-14', maxOsEolDate: null, modelKnown: true }, T))
      .toBe('UPGRADE')
  })
})

describe('parseMaxOs', () => {
  it.each([
    ['windows 11-24h2', { product: 'windows', release: '11-24h2' }],
    ['macos 26', { product: 'macos', release: '26' }],
    ['  Windows   11-24h2  ', { product: 'windows', release: '11-24h2' }],
  ])('%s', (raw, want) => {
    expect(parseMaxOs(raw)).toEqual(want)
  })

  it.each([null, '', 'windows', 'windows 11 24h2'])('읽을 수 없으면 null: %s', (raw) => {
    expect(parseMaxOs(raw)).toBeNull()
  })
})

const ROWS = [
  { edition: 'e', eolDate: '2029-10-09', label: '11 26H2 (E)', policyLink: null },
  { edition: 'w', eolDate: '2028-10-10', label: '11 26H2 (W)', policyLink: null },
]

describe('pickEol', () => {
  it('에디션이 적혀 있으면 그것을 쓴다', () => {
    expect(pickEol(ROWS, 'e')).toMatchObject({ eolDate: '2029-10-09', guessed: false })
    expect(pickEol(ROWS, 'w')).toMatchObject({ eolDate: '2028-10-10', guessed: false })
  })

  it('에디션이 비면 가장 이른 종료일 — 늦게 경고하는 쪽이 위험하다', () => {
    expect(pickEol(ROWS, '')).toMatchObject({ eolDate: '2028-10-10', guessed: true })
  })

  it('갈래가 하나뿐이면 추측이 아니다', () => {
    const one = [{ edition: '', eolDate: '2025-10-14', label: '10 22H2', policyLink: null }]
    expect(pickEol(one, '')).toMatchObject({ eolDate: '2025-10-14', guessed: false })
  })

  it('적힌 에디션이 수집분에 없으면 null — 다른 에디션 날짜를 끌어다 쓰지 않는다', () => {
    expect(pickEol(ROWS, 'e-lts')).toBeNull()
  })

  it('수집분이 없으면 null', () => {
    expect(pickEol([], 'e')).toBeNull()
  })
})

describe('판정하지 못한 자산의 줄(03-decisions 13-152 ①, 리뷰 R-63 바)', () => {
  it('한 번도 수집하지 않았으면 "아직 수집하지 않아" — 범위 밖이 아니라 아직 안 모은 것이다', () => {
    expect(ko.notCollectedCount(3, null)).toBe('아직 OS 릴리스를 수집하지 않아 자산 3건을 판정하지 못했습니다.')
    expect(ko.notCollectedCount(3, null)).not.toContain('수집 범위 밖')
  })

  it('수집한 뒤에는 "수집 범위 밖"', () => {
    expect(ko.notCollectedCount(2, '2026-12-01')).toBe('OS 릴리스가 수집 범위 밖인 자산 2건이 있습니다. 판정하지 못했습니다.')
  })
})
