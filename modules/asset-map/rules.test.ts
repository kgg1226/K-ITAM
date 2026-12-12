import { describe, expect, it } from 'vitest'
import { mergeRecent, type RecentEvent } from './rules'

const t0 = Date.UTC(2026, 10, 24, 9, 0, 0)
const ev = (id: string, sec: number, p: Partial<RecentEvent> = {}): RecentEvent => ({
  id, at: new Date(t0 + sec * 1000), kind: 'ASSIGN', targetId: `a-${id}`, target: `NB-${id}`, actorId: 'u1', ...p,
})
const seat = (id: string, sec: number, p: Partial<RecentEvent> = {}) =>
  ev(id, sec, { kind: 'SEAT_ASSIGN', targetId: 'sketchline', target: 'Sketchline', ...p })

describe('최근 변경 — 섞고 묶기(단계 U-7b)', () => {
  it('자산 이력과 소프트웨어 할당이 시각 순으로 섞여 앞의 다섯 줄', () => {
    const lines = mergeRecent([ev('a', 10), seat('s', 50), ev('b', 30, { kind: 'RETURN' }), ev('c', 5), ev('d', 1), ev('e', 0)], 5)
    expect(lines.map((l) => l.id)).toEqual(['s', 'b', 'a', 'c', 'd'])
  })
  it('같은 수행자 · 같은 소프트웨어 · 1분 안의 할당 셋은 "· 3명" 한 줄', () => {
    const lines = mergeRecent([seat('1', 0), seat('2', 20), seat('3', 55), ev('x', 30)], 5)
    expect(lines.map((l) => [l.id, l.count])).toEqual([['3', 3], ['x', 1]])
  })
  it('1분을 넘거나 · 다른 수행자 · 다른 소프트웨어 · 수행자 없음은 묶지 않는다', () => {
    const lines = mergeRecent([
      seat('1', 0), seat('2', 61), seat('3', 70, { actorId: 'u2' }), seat('4', 75, { targetId: 'talkbase' }),
      seat('5', 80, { actorId: null }), seat('6', 81, { actorId: null }),
    ], 10)
    expect(lines.map((l) => l.count)).toEqual([1, 1, 1, 1, 1, 1])
  })
  it('해제는 묶지 않는다', () => {
    expect(mergeRecent([seat('1', 0, { kind: 'SEAT_RELEASE' }), seat('2', 10, { kind: 'SEAT_RELEASE' })], 5)).toHaveLength(2)
  })
})
