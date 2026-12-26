import { describe, expect, it } from 'vitest'
import { gradeOfSum, securityGrade } from './security-grade'

describe('보안 등급 — 세 점수의 합(03-decisions 7-2)', () => {
  it('7~9점은 1등급', () => {
    expect(securityGrade(3, 3, 3)).toBe(1)
    expect(securityGrade(3, 2, 2)).toBe(1)
    expect(securityGrade(1, 3, 3)).toBe(1)
  })
  it('5~6점은 2등급', () => {
    expect(securityGrade(2, 2, 2)).toBe(2)
    expect(securityGrade(1, 1, 3)).toBe(2)
    expect(securityGrade(2, 2, 1)).toBe(2)
  })
  it('3~4점은 3등급', () => {
    expect(securityGrade(1, 1, 1)).toBe(3)
    expect(securityGrade(1, 2, 1)).toBe(3)
  })
  it('경계 — 4점은 3등급, 5점은 2등급, 6점은 2등급, 7점은 1등급', () => {
    expect(securityGrade(2, 1, 1)).toBe(3)
    expect(securityGrade(3, 1, 1)).toBe(2)
    expect(securityGrade(3, 2, 1)).toBe(2)
    expect(securityGrade(3, 3, 1)).toBe(1)
  })
  it('1 · 2 · 3 밖의 점수는 받지 않는다', () => {
    expect(() => securityGrade(0, 1, 1)).toThrow(RangeError)
    expect(() => securityGrade(1, 4, 1)).toThrow(RangeError)
    expect(() => securityGrade(1, 1, 1.5)).toThrow(RangeError)
  })
  it('합으로 등급 — 직무 화면 점수 띠 3~9 (리뷰 R-304)', () => {
    expect([3, 4, 5, 6, 7, 8, 9].map(gradeOfSum)).toEqual([3, 3, 2, 2, 1, 1, 1])
  })
})
