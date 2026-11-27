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

// 소프트웨어 목록 필터 버튼의 좌석 셋(03-decisions 13-3, 05-questions U12-2 (가)).
describe('seatFlags', () => {
  it('빈 좌석 많음은 빈 좌석이 보유의 30% 이상 — 29% 는 빠지고 30% 는 든다', async () => {
    const { seatFlags } = await import('./seat')
    // 100석 중 71명 → 빈 29석(29%)
    expect(seatFlags([{ used: 71, seatTotal: 100 }]).idle).toBe(false)
    // 100석 중 70명 → 빈 30석(30%)
    expect(seatFlags([{ used: 70, seatTotal: 100 }]).idle).toBe(true)
    // 10석 중 7명 → 빈 3석(30%) — 소수 없이 정수로 견준다
    expect(seatFlags([{ used: 7, seatTotal: 10 }]).idle).toBe(true)
  })

  it('상한 없는 플랜 · 좌석이 숨겨진 플랜 · 0석 플랜은 세지 않는다', async () => {
    const { seatFlags } = await import('./seat')
    expect(seatFlags([{ used: 0, seatTotal: null }])).toEqual({ over: false, full: false, idle: false })
    expect(seatFlags([{}])).toEqual({ over: false, full: false, idle: false })
    expect(seatFlags([{ used: 0, seatTotal: 0 }])).toEqual({ over: false, full: false, idle: false })
  })

  it('플랜 하나라도 넘으면 좌석 초과, 초과가 없고 하나라도 같으면 한도 도달 — 둘은 겹치지 않는다', async () => {
    const { seatFlags } = await import('./seat')
    expect(seatFlags([{ used: 11, seatTotal: 10 }, { used: 5, seatTotal: 5 }])).toEqual({ over: true, full: false, idle: false })
    expect(seatFlags([{ used: 5, seatTotal: 5 }, { used: 2, seatTotal: 10 }])).toEqual({ over: false, full: true, idle: true })
  })
})
