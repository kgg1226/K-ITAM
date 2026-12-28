import { describe, expect, it } from 'vitest'
import { cpiRates } from '../rules'

/** 소비자물가 수집의 셈(05-operations "소비자물가 수집", 리뷰 R-101) — 지수를 전년 동월 대비 상승률로 */
describe('cpiRates — (그달 지수 ÷ 12개월 앞 지수 − 1) × 100, 소수 한 자리', () => {
  // 실제 응답(테스트용 키, 2026-12-08 확인)의 지수 — 2024-01 113.17, 2025-01 115.71 → 2.2%(공표된 그달 상승률과 같다)
  const rows = [
    { TIME: '202401', DATA_VALUE: '113.17' },
    { TIME: '202402', DATA_VALUE: '113.78' },
    { TIME: '202501', DATA_VALUE: '115.71' },
    { TIME: '202502', DATA_VALUE: '116.08' },
    { TIME: '202503', DATA_VALUE: '116.29' },
  ]
  it('12개월 앞 지수가 있는 달만 — 달 순', () => {
    expect(cpiRates(rows)).toEqual([{ period: '2025-01', rate: 2.2 }, { period: '2025-02', rate: 2 }])
  })
  it('숫자가 아닌 값 · 0 · 틀린 달은 뺀다', () => {
    expect(cpiRates([
      { TIME: '202401', DATA_VALUE: '0' }, { TIME: '202501', DATA_VALUE: '100' },
      { TIME: '2024-02', DATA_VALUE: '100' }, { TIME: '202502', DATA_VALUE: '101' },
      { TIME: '202403', DATA_VALUE: null }, { TIME: '202503', DATA_VALUE: '101' },
    ])).toEqual([])
  })
  it('내린 달은 음수 — 100 → 99.95 는 -0.1%(0 에서 먼 쪽 반올림)', () => {
    expect(cpiRates([{ TIME: '202401', DATA_VALUE: '100' }, { TIME: '202501', DATA_VALUE: '99.95' }])).toEqual([{ period: '2025-01', rate: -0.1 }])
  })
})
