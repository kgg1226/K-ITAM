import { describe, expect, it } from 'vitest'
import { seatState } from './seat'

// 좌석 상태의 말(03-decisions ⑩ 용어, 06-glossary) — 초과는 "1석 초과", 같으면 "좌석 한도 도달".
describe('seatState', () => {
  it('쓰는 좌석 > 보유 좌석이면 초과와 넘긴 수', () => {
    expect(seatState(34, 33)).toEqual({ kind: 'over', over: 1 })
    // 상한 0 에 한 명이라도 있으면 초과다(03-flows 10)
    expect(seatState(1, 0)).toEqual({ kind: 'over', over: 1 })
  })

  it('같으면 한도 도달, 적으면 아무 표시 없음', () => {
    expect(seatState(33, 33)).toEqual({ kind: 'full' })
    expect(seatState(32, 33)).toEqual({ kind: 'ok' })
  })

  it('상한이 없거나 0석에 0명이면 표시 없음', () => {
    expect(seatState(12, null)).toEqual({ kind: 'ok' })
    expect(seatState(0, 0)).toEqual({ kind: 'ok' })
  })
})
