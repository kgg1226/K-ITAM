import { describe, expect, it } from 'vitest'
import {
  isLossKind, kindCounts, kindFilterOf, openDays, violationActionProblem, violationDaysOf, violationDiff, violationKey, violationKindOf, violationReviewCounts,
} from './rules'

describe('보안 사고 값 줄 — R-240', () => {
  it('0 인 종류는 빼고 종류 순서로 센다', () => {
    expect(kindCounts(['OTHER', 'LOSS', 'MALWARE', 'LOSS'])).toEqual([
      { kind: 'LOSS', n: 2 },
      { kind: 'MALWARE', n: 1 },
      { kind: 'OTHER', n: 1 },
    ])
  })

  it('신고가 없으면 빈 배열', () => {
    expect(kindCounts([])).toEqual([])
  })
})

describe('종류 선택 칸', () => {
  it('목록에 있는 값만 받는다', () => {
    expect(kindFilterOf('LEAK')).toBe('LEAK')
    expect(kindFilterOf(['CARRY', 'LOSS'])).toBe('CARRY')
    expect(kindFilterOf('xyz')).toBeNull()
    expect(kindFilterOf(undefined)).toBeNull()
  })

  it('분실만 분실 판정 버튼을 쓴다', () => {
    expect(isLossKind('LOSS')).toBe(true)
    expect(isLossKind('MALWARE')).toBe(false)
  })
})

describe('보안 위반 조치(03-flows 46 · 26, 리뷰 R-277)', () => {
  it('기준 일수 — 1~90 의 정수, 아니면 7', () => {
    expect(violationDaysOf(undefined)).toBe(7)
    expect(violationDaysOf('')).toBe(7)
    expect(violationDaysOf('14')).toBe(14)
    expect(violationDaysOf('0')).toBe(7)
    expect(violationDaysOf('91')).toBe(7)
    expect(violationDaysOf('3.5')).toBe(7)
    expect(violationDaysOf('abc')).toBe(7)
  })

  it('종류 선택 칸 — 목록에 없으면 전체', () => {
    expect(violationKindOf('LOAN_OVERDUE')).toBe('LOAN_OVERDUE')
    expect(violationKindOf(['ENDPOINT', 'X'])).toBe('ENDPOINT')
    expect(violationKindOf('LOSS')).toBeNull()
    expect(violationKindOf(undefined)).toBeNull()
  })

  it('수집 차이 — 새 위반은 열고, 풀린 열린 줄은 닫고, 보지 않은 종류는 닫지 않는다', () => {
    const detected = [
      { kind: 'CARRY_OVERDUE' as const, assetId: 'a1', personId: null, detectedOn: '2026-12-10' },
      { kind: 'PLEDGE_TRAINING' as const, assetId: null, personId: 'p1', detectedOn: '2026-12-24' },
    ]
    const open = [
      { id: 'c1', openKey: 'CARRY_OVERDUE:a1', kind: 'CARRY_OVERDUE' },
      { id: 'c2', openKey: 'LOAN_OVERDUE:a2', kind: 'LOAN_OVERDUE' },
      { id: 'c3', openKey: 'ENDPOINT:a3', kind: 'ENDPOINT' },
    ]
    const d = violationDiff(detected, open, new Set(['ENDPOINT']))
    expect(d.open.map(violationKey)).toEqual(['PLEDGE_TRAINING:p1'])
    expect(d.close).toEqual(['c2'])
  })

  it('조치 기록 검사 — 해당 없음은 메모 필수, 날짜는 탐지일 ~ 오늘', () => {
    const ok = { action: 'NOTICE', actionOn: '2026-12-20', memo: '' }
    expect(violationActionProblem(ok, '2026-12-10', '2026-12-24')).toBeNull()
    expect(violationActionProblem({ ...ok, action: 'X' }, '2026-12-10', '2026-12-24')).toBe('action')
    expect(violationActionProblem({ ...ok, actionOn: '2026/12/20' }, '2026-12-10', '2026-12-24')).toBe('shape')
    expect(violationActionProblem({ ...ok, actionOn: '2026-12-25' }, '2026-12-10', '2026-12-24')).toBe('future')
    expect(violationActionProblem({ ...ok, actionOn: '2026-12-09' }, '2026-12-10', '2026-12-24')).toBe('early')
    expect(violationActionProblem({ ...ok, action: 'NOT_APPLICABLE', memo: '  ' }, '2026-12-10', '2026-12-24')).toBe('memo')
    expect(violationActionProblem({ ...ok, action: 'NOT_APPLICABLE', memo: '업무용 예외 승인' }, '2026-12-10', '2026-12-24')).toBeNull()
    expect(violationActionProblem({ ...ok, memo: 'x'.repeat(201) }, '2026-12-10', '2026-12-24')).toBe('tooLong')
  })

  it('반기 건수 — 그 반기에 탐지되어 기준 일수를 채운 줄만, 조치는 조치 구분이 있는 줄', () => {
    const rows = [
      { kind: 'ENDPOINT', detectedOn: '2026-07-01', resolvedOn: null, action: null },
      { kind: 'ENDPOINT', detectedOn: '2026-08-01', resolvedOn: '2026-08-20', action: 'NOTICE' },
      // 기준(7일) 전에 풀림 — 세지 않는다
      { kind: 'ENDPOINT', detectedOn: '2026-09-01', resolvedOn: '2026-09-05', action: null },
      // 앞 반기 — 세지 않는다
      { kind: 'LOAN_OVERDUE', detectedOn: '2026-06-30', resolvedOn: null, action: null },
      { kind: 'PLEDGE_TRAINING', detectedOn: '2026-12-01', resolvedOn: null, action: 'NOT_APPLICABLE' },
    ]
    const c = violationReviewCounts(rows, '2026-07-01', '2026-12-31', '2026-12-24', 7)
    expect(c.violations.ENDPOINT).toEqual({ detected: 2, acted: 1 })
    expect(c.violations.LOAN_OVERDUE).toEqual({ detected: 0, acted: 0 })
    expect(c.violations.PLEDGE_TRAINING).toEqual({ detected: 1, acted: 1 })
    expect(c.violations.CARRY_OVERDUE).toEqual({ detected: 0, acted: 0 })
  })

  it('열린 날 수', () => {
    expect(openDays('2026-12-10', '2026-12-24')).toBe(14)
    expect(openDays('2026-12-24', '2026-12-24')).toBe(0)
  })
})
