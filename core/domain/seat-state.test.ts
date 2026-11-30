import { describe, expect, it } from 'vitest'
import { seatOverAfter, seatState } from './seat'

// 좌석 상태의 말(03-decisions ⑩ 용어, 06-glossary) — 초과는 "1석 초과". 같은 것은 알리지 않는다(13-65, 리뷰 R-48).
describe('seatState', () => {
  it('쓰는 좌석 > 보유 좌석이면 초과와 넘긴 수', () => {
    expect(seatState(34, 33)).toEqual({ kind: 'over', over: 1 })
    // 상한 0 에 한 명이라도 있으면 초과다(03-flows 10)
    expect(seatState(1, 0)).toEqual({ kind: 'over', over: 1 })
  })

  it('같거나 적으면 아무 표시 없음 — "좌석 한도 도달" 은 없다(13-65)', () => {
    expect(seatState(33, 33)).toEqual({ kind: 'ok' })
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
    expect(seatFlags([{ used: 0, seatTotal: null }])).toEqual({ over: false, idle: false })
    expect(seatFlags([{}])).toEqual({ over: false, idle: false })
    expect(seatFlags([{ used: 0, seatTotal: 0 }])).toEqual({ over: false, idle: false })
  })

  it('플랜 하나라도 넘으면 좌석 초과 — 꽉 찬 플랜(5 / 5)은 어느 쪽에도 들지 않는다(13-65)', async () => {
    const { seatFlags } = await import('./seat')
    expect(seatFlags([{ used: 11, seatTotal: 10 }, { used: 5, seatTotal: 5 }])).toEqual({ over: true, idle: false })
    expect(seatFlags([{ used: 5, seatTotal: 5 }])).toEqual({ over: false, idle: false })
    expect(seatFlags([{ used: 5, seatTotal: 5 }, { used: 2, seatTotal: 10 }])).toEqual({ over: false, idle: true })
    // 한 플랜은 넘기고 다른 플랜은 비면 둘 다다 — 필터 버튼을 AND 로 묶을 수 있다
    expect(seatFlags([{ used: 1, seatTotal: 0 }, { used: 0, seatTotal: 10 }])).toEqual({ over: true, idle: true })
  })
})

// 할당하면 상한을 넘게 되는가(03-decisions 13-65, 리뷰 R-48) — 넘길 때만 묻는 경고의 판정.
describe('seatOverAfter', () => {
  it('꽉 찬 플랜에 한 명 — 3 / 2 로 1석 초과(기준 그림 U1)', () => {
    expect(seatOverAfter(2, 2, 1)).toEqual({ used: 2, total: 2, after: 3, over: 1 })
  })

  it('딱 채우는 것은 넘는 것이 아니다 — 9 / 10 에 한 명, 8 / 10 에 두 명', () => {
    expect(seatOverAfter(9, 10, 1)).toBeNull()
    expect(seatOverAfter(8, 10, 2)).toBeNull()
  })

  it('여럿을 한 번에 — 8 / 10 에 다섯 명이면 13 / 10 로 3석 초과', () => {
    expect(seatOverAfter(8, 10, 5)).toEqual({ used: 8, total: 10, after: 13, over: 3 })
  })

  it('이미 넘긴 플랜에 한 명을 더하면 넘는 수가 는다 — 12 / 10 로 2석 초과', () => {
    expect(seatOverAfter(11, 10, 1)).toEqual({ used: 11, total: 10, after: 12, over: 2 })
  })

  it('상한이 없으면 넘지 않는다', () => {
    expect(seatOverAfter(120, null, 30)).toBeNull()
  })

  it('좌석을 쓰지 않는 할당(더할 좌석 0)은 묻지 않는다 — 이미 넘긴 플랜이어도', () => {
    expect(seatOverAfter(2, 2, 0)).toBeNull()
    expect(seatOverAfter(11, 10, 0)).toBeNull()
    expect(seatOverAfter(2, 2, -1)).toBeNull()
  })

  it('상한 0 에 한 명 — 1 / 0 로 1석 초과', () => {
    expect(seatOverAfter(0, 0, 1)).toEqual({ used: 0, total: 0, after: 1, over: 1 })
  })
})

// 소프트웨어 한 줄의 좌석 합(U-12d, 정본 Ex03) — 상한 있는 플랜만 더하고, 플랜마다의 빈 좌석을 더한다.
describe('seatSum', () => {
  it('상한 있는 플랜만 더한다 — 상한 없는 플랜의 이용자는 합에 넣지 않는다', async () => {
    const { seatSum } = await import('./seat')
    expect(seatSum([
      { used: 31, seatTotal: 33, members: 31 },
      { used: 0, seatTotal: null, members: 12 },
    ])).toEqual({ kind: 'limited', used: 31, total: 33, free: 2, over: 0 })
  })

  it('한 플랜의 초과가 다른 플랜의 빈 좌석을 지우지 않는다', async () => {
    const { seatSum } = await import('./seat')
    // 34/33(1석 초과) + 3/5(빈 2석) → 합 37/38 이지만 빈 좌석은 2석이다(38-37=1 이 아니다)
    expect(seatSum([{ used: 34, seatTotal: 33 }, { used: 3, seatTotal: 5 }])).toEqual({ kind: 'limited', used: 37, total: 38, free: 2, over: 1 })
  })

  it('넘긴 좌석을 함께 센다 — 180석 중 34 사용 · 빈 147 · 초과 1석, 보유 − 사용 = 빈 − 초과(리뷰 55)', async () => {
    const { seatSum } = await import('./seat')
    const s = seatSum([{ used: 34, seatTotal: 33 }, { used: 0, seatTotal: 147 }])
    expect(s).toEqual({ kind: 'limited', used: 34, total: 180, free: 147, over: 1 })
    if (s.kind === 'limited') expect(s.total - s.used).toBe(s.free - s.over)
  })

  it('상한 없는 플랜만 있으면 이용자 수 · 무제한, 플랜이 없으면 none, 좌석이 숨김이면 hidden', async () => {
    const { seatSum } = await import('./seat')
    expect(seatSum([{ used: 0, seatTotal: null, members: 12 }])).toEqual({ kind: 'unlimited', members: 12 })
    expect(seatSum([])).toEqual({ kind: 'none' })
    expect(seatSum([{}, {}])).toEqual({ kind: 'hidden' })
  })
})
