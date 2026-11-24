import { describe, expect, it } from 'vitest'
import { SESSION_IDLE_SEC, SESSION_MAX_MS, SESSION_TOUCH_SEC, isSessionTooOld, sessionPolicyText } from './session'

describe('세션 정책(07-permissions "세션 정책", 단계 U-6a)', () => {
  const login = new Date('2026-11-24T00:00:00Z')
  const at = (ms: number) => new Date(login.getTime() + ms)

  it('로그인한 지 8시간이 되는 순간부터 너무 오래된 세션이다', () => {
    expect(isSessionTooOld(login, at(SESSION_MAX_MS - 1))).toBe(false)
    expect(isSessionTooOld(login, at(SESSION_MAX_MS))).toBe(true)
    expect(isSessionTooOld(login, at(7 * 24 * 3_600_000))).toBe(true) // 배포 전에 만든 7일짜리 세션도 끊는다
  })

  it('값은 07 의 표와 같다 — 8시간 · 유휴 30분 · 5분에 한 번 기록', () => {
    expect(SESSION_MAX_MS).toBe(8 * 3_600_000)
    expect(SESSION_IDLE_SEC).toBe(30 * 60)
    expect(SESSION_TOUCH_SEC).toBe(5 * 60)
    expect(sessionPolicyText()).toBe('세션 만료 8시간 · 유휴 30분 (고정)')
  })
})
