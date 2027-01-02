// 펼치는 상자의 화면 안 배치(rulebook 04-ui "폰 너비", 리뷰 R-404)
import { describe, expect, it } from 'vitest'
import { POP_MARGIN, popLift, popMaxWidth, popShift, sidePlace } from './pop-edge'

describe('popShift', () => {
  it('화면 안이면 이동하지 않는다 — 1280px 의 위치는 그대로', () => {
    expect(popShift(900, 1240, 1280)).toBe(0)
    expect(popShift(16, 374, 390)).toBe(0)
  })

  it('왼쪽으로 나간 만큼만 오른쪽으로 — 알림 목록 390px(왼쪽 -288px)', () => {
    expect(popShift(-288, 52, 390)).toBe(304)
    expect(popShift(-288 + 304, 52 + 304, 390)).toBe(0)
  })

  it('오른쪽으로 나간 만큼만 왼쪽으로 — 여러 개 선택 칸 768px', () => {
    expect(popShift(500, 788, 768)).toBe(-36)
  })

  it('양쪽 여백을 모두 지킬 수 없으면 왼쪽 끝을 맞춘다', () => {
    expect(popShift(0, 400, 390)).toBe(POP_MARGIN)
    expect(popShift(50, 450, 390)).toBe(POP_MARGIN - 50)
  })
})

describe('popMaxWidth', () => {
  it('화면 폭에서 좌우 여백을 뺀다', () => {
    expect(popMaxWidth(360)).toBe(328)
    expect(popMaxWidth(20)).toBe(0)
  })
})

describe('sidePlace', () => {
  it('오른쪽에 들어가면 오른쪽', () => {
    expect(sidePlace({ left: 100, right: 300 }, 260, 1280)).toEqual({ side: 'right', left: 308 })
  })
  it('오른쪽에 없고 왼쪽에 들어가면 왼쪽', () => {
    expect(sidePlace({ left: 900, right: 1100 }, 260, 1280)).toEqual({ side: 'left', left: 632 })
  })
  it('어디에도 없으면 아래에 전체 폭', () => {
    expect(sidePlace({ left: 200, right: 370 }, 260, 390)).toEqual({ side: 'below', left: 16, width: 358 })
  })
})

describe('popLift', () => {
  it('아래 공간이 충분하면 그대로', () => {
    expect(popLift(1000, 300, 2000)).toBe(1000)
  })
  it('페이지 끝에 딱 닿으면(여백 포함) 그대로', () => {
    expect(popLift(1684, 300, 2000)).toBe(1684)
  })
  it('페이지 끝을 넘으면 넘는 만큼만 위로', () => {
    expect(popLift(1800, 300, 2000)).toBe(1684)
  })
  it('상자가 페이지보다 길면 위쪽 여백에 맞춤', () => {
    expect(popLift(100, 900, 800)).toBe(POP_MARGIN)
  })
})
