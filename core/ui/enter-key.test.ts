import { describe, expect, it } from 'vitest'
import { isSendEnter } from './enter-key'

const key = (k: string, keyCode: number, isComposing: boolean) => ({ key: k, keyCode, nativeEvent: { isComposing } })

describe('Enter 로 보내는 칸 — 한글 조합 중이면 보내지 않는다(리뷰 52)', () => {
  it('조합 중 Enter(글자 확정)는 보내지 않는다', () => {
    expect(isSendEnter(key('Enter', 229, true))).toBe(false)
    expect(isSendEnter(key('Enter', 13, true))).toBe(false)
  })

  it('조합 값이 먼저 풀린 확정 Enter(사파리 — keyCode 229 만 남음)도 보내지 않는다', () => {
    expect(isSendEnter(key('Enter', 229, false))).toBe(false)
  })

  it('조합이 끝난 뒤의 Enter 는 보낸다', () => {
    expect(isSendEnter(key('Enter', 13, false))).toBe(true)
  })

  it('Enter 가 아닌 키는 보내지 않는다', () => {
    expect(isSendEnter(key('a', 65, false))).toBe(false)
    expect(isSendEnter(key('Process', 229, true))).toBe(false)
  })
})
