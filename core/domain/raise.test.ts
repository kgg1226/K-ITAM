import { describe, expect, it } from 'vitest'
import { chainRaise, companyRaise, expectedRaise, pairRaise, pairRaises, parseRaise, raisedAmount, type ChainContract } from './raise'

/** 내년 예상 인상률(03-flows 13 · 03-decisions 13-189, 리뷰 R-101 완료 조건 — 순서마다 한 경우씩) */
const c = (id: string, previousId: string | null, cycle: string, krw: number, startDate: string, createdAt = 0): ChainContract =>
  ({ id, previousId, cycle, krw: BigInt(krw), startDate, createdAt })

describe('expectedRaise — 관리자 값 → 갱신 기록 → 회사 평균 → 소비자물가 → 없음', () => {
  it('관리자 값이 있으면 나머지가 있어도 관리자 값', () => {
    expect(expectedRaise({ admin: 5, chain: 12, company: 7.5, cpi: 3.1 })).toEqual({ pct: 5, source: 'ADMIN' })
  })
  it('관리자 값 0 도 값이다 — 0% 를 적으면 갱신 기록으로 넘어가지 않는다', () => {
    expect(expectedRaise({ admin: 0, chain: 12, company: null, cpi: null })).toEqual({ pct: 0, source: 'ADMIN' })
  })
  it('관리자 값이 없으면 이 소프트웨어 갱신 기록', () => {
    expect(expectedRaise({ admin: null, chain: 12, company: 7.5, cpi: 3.1 })).toEqual({ pct: 12, source: 'CHAIN' })
  })
  it('갱신 기록도 없으면 회사 평균', () => {
    expect(expectedRaise({ admin: null, chain: null, company: 7.5, cpi: 3.1 })).toEqual({ pct: 7.5, source: 'COMPANY' })
  })
  it('회사 평균도 없으면 소비자물가', () => {
    expect(expectedRaise({ admin: null, chain: null, company: null, cpi: 3.1 })).toEqual({ pct: 3.1, source: 'CPI' })
  })
  it('소비자물가도 없으면 0% 와 근거 "없음"', () => {
    expect(expectedRaise({ admin: null, chain: null, company: null, cpi: null })).toEqual({ pct: 0, source: 'NONE' })
  })
})

describe('chainRaise — 사슬의 가장 최근 두 계약, 주기가 같을 때만(13-174 ⑤)', () => {
  it('연간 240만 → 268.8만이면 12%', () => {
    expect(chainRaise([c('a', null, 'ANNUAL', 2_400_000, '2025-01-01'), c('b', 'a', 'ANNUAL', 2_688_000, '2026-01-01')])).toBe(12)
  })
  it('가장 최근 두 계약만 본다 — 더 앞의 갱신은 보지 않는다', () => {
    const list = [
      c('a', null, 'ANNUAL', 1_000_000, '2024-01-01'),
      c('b', 'a', 'ANNUAL', 2_000_000, '2025-01-01'),
      c('d', 'b', 'ANNUAL', 2_100_000, '2026-01-01'),
    ]
    expect(chainRaise(list)).toBe(5)
  })
  it('주기가 다르면 사슬을 건너뛴다(월간 → 연간)', () => {
    expect(chainRaise([c('a', null, 'MONTHLY', 200_000, '2025-01-01'), c('b', 'a', 'ANNUAL', 2_400_000, '2026-01-01')])).toBeNull()
  })
  it('가장 최근 계약에 앞 계약이 없으면 없다 — 앞의 사슬이 있어도', () => {
    const list = [
      c('a', null, 'ANNUAL', 1_000_000, '2024-01-01'),
      c('b', 'a', 'ANNUAL', 1_100_000, '2025-01-01'),
      c('x', null, 'ANNUAL', 500_000, '2026-01-01'),
    ]
    expect(chainRaise(list)).toBeNull()
  })
  it('같은 날 시작한 계약은 늦게 만든 것이 가장 최근', () => {
    const list = [
      c('a', null, 'ANNUAL', 1_000_000, '2025-01-01', 1),
      c('b', 'a', 'ANNUAL', 1_030_000, '2026-01-01', 2),
      c('z', null, 'ANNUAL', 9_000_000, '2026-01-01', 1),
    ]
    expect(chainRaise(list)).toBe(3)
  })
  it('앞 금액이 0 이면 없다', () => {
    expect(chainRaise([c('a', null, 'ANNUAL', 0, '2025-01-01'), c('b', 'a', 'ANNUAL', 100, '2026-01-01')])).toBeNull()
  })
  it('인하도 그대로 — 100만 → 95만이면 -5%', () => {
    expect(pairRaise({ cycle: 'ANNUAL', krw: 1_000_000n }, { cycle: 'ANNUAL', krw: 950_000n })).toBe(-5)
  })
  it('소수 둘째 자리는 0 에서 먼 쪽으로 반올림 — 3.05% → 3.1%, -3.05% → -3.1%', () => {
    expect(pairRaise({ cycle: 'ANNUAL', krw: 1_000_000n }, { cycle: 'ANNUAL', krw: 1_030_500n })).toBe(3.1)
    expect(pairRaise({ cycle: 'ANNUAL', krw: 1_000_000n }, { cycle: 'ANNUAL', krw: 969_500n })).toBe(-3.1)
  })
})

describe('companyRaise — 갱신 기록 3건 이상의 평균', () => {
  it('셋이면 평균(소수 한 자리)', () => {
    expect(companyRaise([5, 10, 7.5])).toBe(7.5)
    expect(companyRaise([3, 3, 4])).toBe(3.3)
  })
  it('둘이면 건너뛴다', () => {
    expect(companyRaise([5, 10])).toBeNull()
  })
  it('갱신 기록은 주기가 같은 앞 계약이 있는 계약마다 하나 — 주기가 다른 쌍 · 사슬 밖 앞 계약은 세지 않는다', () => {
    const list = [
      c('a', null, 'ANNUAL', 1_000_000, '2024-01-01'),
      c('b', 'a', 'ANNUAL', 1_100_000, '2025-01-01'),
      c('d', 'b', 'MONTHLY', 100_000, '2026-01-01'),
      c('e', 'gone', 'ANNUAL', 100_000, '2026-01-01'),
    ]
    expect(pairRaises(list)).toEqual([10])
  })
})

describe('raisedAmount — 올해 × (1 + 인상률), 원 단위 내림', () => {
  it('시안의 숫자 — 240만 × 3.1% = 2,474,400 · 180만 × 7.5% = 1,935,000', () => {
    expect(raisedAmount(2_400_000n, 3.1)).toBe(2_474_400n)
    expect(raisedAmount(1_800_000n, 7.5)).toBe(1_935_000n)
  })
  it('나누어떨어지지 않으면 내림 — 999원 × 3.1% = 1,029.969 → 1,029', () => {
    expect(raisedAmount(999n, 3.1)).toBe(1_029n)
  })
  it('0% 면 그대로, 음수면 줄어든다', () => {
    expect(raisedAmount(1_000_000n, 0)).toBe(1_000_000n)
    expect(raisedAmount(1_000_000n, -5)).toBe(950_000n)
  })
})

describe('parseRaise — 관리자 값 칸(−50 ~ 100, 소수 한 자리)', () => {
  it('빈 칸은 null(자동)', () => expect(parseRaise('  ')).toBeNull())
  it('정수 · 소수 한 자리 · 음수', () => {
    expect(parseRaise('5')).toBe(5)
    expect(parseRaise('3.1')).toBe(3.1)
    expect(parseRaise('-2.5')).toBe(-2.5)
  })
  it('범위 밖 · 소수 둘째 자리 · 글자는 틀림', () => {
    expect(parseRaise('100.1')).toBeUndefined()
    expect(parseRaise('-50.5')).toBeUndefined()
    expect(parseRaise('3.14')).toBeUndefined()
    expect(parseRaise('오')).toBeUndefined()
  })
})
