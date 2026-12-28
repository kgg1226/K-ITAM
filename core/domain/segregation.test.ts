import { describe, expect, it } from 'vitest'
import { SEG_KINDS, changeWorkOf, defaultReviewer, halfDays, halfLabel, rangeWords, tallySegregation, workSentence } from './segregation'

describe('직무 분리 보완 검토(03-flows 26, 13-318 · 리뷰 R-270)', () => {
  it('종류마다 세고 0건 종류도 남긴다 — 처리자 줄은 1건 이상만, 표 순서', () => {
    const c = tallySegregation(1, [
      { kind: 'SELF_REQUEST', actor: 'u1' }, { kind: 'DISPOSE', actor: 'u1' }, { kind: 'DISPOSE', actor: 'u2' }, { kind: 'DISPOSE', actor: 'u1' },
      { kind: 'PERMISSION', actor: null },
    ])
    expect(c.kinds).toEqual({ DISPOSE: 3, PERMISSION: 1, LEFT: 0, PURGE: 0, IMPORT_REVERT: 0, SELF_REQUEST: 1 })
    expect(c.byActor).toEqual([
      { kind: 'DISPOSE', actor: 'u1', count: 2 }, { kind: 'DISPOSE', actor: 'u2', count: 1 },
      { kind: 'PERMISSION', actor: null, count: 1 }, { kind: 'SELF_REQUEST', actor: 'u1', count: 1 },
    ])
    expect(Object.keys(c.kinds)).toEqual([...SEG_KINDS])
  })

  it('반기 이름 · 범위', () => {
    expect(halfLabel('2026-H2')).toBe('2026년 하반기')
    expect(halfLabel('2027-H1')).toBe('2027년 상반기')
    expect(halfDays('2026-H1')).toEqual({ from: '2026-01-01', to: '2026-06-30' })
    expect(halfDays('2026-H2')).toEqual({ from: '2026-07-01', to: '2026-12-31' })
    expect(halfDays('2026')).toBeNull()
  })

  it('검토자 미리 선택 — 최고 관리자가 둘 이상일 때만, 본인이 아닌 사람', () => {
    const can = new Set(['p1', 'p2'])
    expect(defaultReviewer(['p1'], 'p1', can)).toBeNull()
    expect(defaultReviewer(['p1', 'p2'], 'p1', can)).toBe('p2')
    expect(defaultReviewer(['p2', 'p1'], 'p1', can)).toBe('p2')
    // 다른 최고 관리자에 사람이 없거나 선택할 수 없으면 비운다
    expect(defaultReviewer(['p1', null], 'p1', can)).toBeNull()
    expect(defaultReviewer(['p1', 'p9'], 'p1', can)).toBeNull()
  })
})

describe('"보기 →" 주소 조건 · 결과 문장(13-356)', () => {
  it('작업 조건은 아는 값만', () => {
    expect(changeWorkOf('LEFT')).toBe('LEFT')
    expect(changeWorkOf('SELF_REQUEST')).toBe('SELF_REQUEST')
    expect(changeWorkOf('DISPOSE')).toBeNull()
    expect(changeWorkOf(['LEFT', 'PURGE'])).toBeNull()
    expect(changeWorkOf('toString')).toBeNull()
  })
  it('기간 — 반기면 반기 이름, 아니면 날짜 범위, title 은 날짜 범위', () => {
    expect(rangeWords('2026-07-01', '2026-12-31')).toEqual({ text: '2026년 하반기', title: '2026/07/01 ~ 2026/12/31' })
    expect(rangeWords('2026-01-01', '2026-06-30')?.text).toBe('2026년 상반기')
    expect(rangeWords('2026-07-01', '2026-12-30')?.text).toBe('2026/07/01 ~ 2026/12/30')
    expect(rangeWords(undefined, undefined)).toBeNull()
  })
  it('결과 문장', () => {
    expect(workSentence('퇴사 처리', { text: '2026년 하반기' }, 3)).toBe('퇴사 처리만 · 2026년 하반기 · 3건')
    expect(workSentence('권한 변경', null, 1200)).toBe('권한 변경만 · 1,200건')
  })
})
