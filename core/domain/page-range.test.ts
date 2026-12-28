import { describe, expect, it } from 'vitest'
import { pageNumbers, pageParam, pageRange, sizeParam } from './page-range'

describe('pageRange — 쪽 구분 셈(step-U U-12c)', () => {
  it('24건을 8건씩 — 1쪽은 1–8, 3쪽은 17–24', () => {
    expect(pageRange(24, 8, 1)).toEqual({ page: 1, pages: 3, skip: 0, from: 1, to: 8 })
    expect(pageRange(24, 8, 3)).toEqual({ page: 3, pages: 3, skip: 16, from: 17, to: 24 })
  })
  it('마지막 쪽이 덜 차면 끝 순번이 전체 건수다 — 51건 50건씩의 2쪽은 51–51', () => {
    expect(pageRange(51, 50, 2)).toEqual({ page: 2, pages: 2, skip: 50, from: 51, to: 51 })
    expect(pageRange(50, 50, 1)).toEqual({ page: 1, pages: 1, skip: 0, from: 1, to: 50 })
  })
  it('넘친 쪽은 마지막 쪽으로, 0 · 음수 · 숫자가 아닌 값은 1쪽으로', () => {
    expect(pageRange(24, 8, 9).page).toBe(3)
    expect(pageRange(24, 8, 0).page).toBe(1)
    expect(pageRange(24, 8, -2).page).toBe(1)
    expect(pageRange(24, 8, Number.NaN).page).toBe(1)
    expect(pageRange(24, 8, 2.7).page).toBe(2)
  })
  it('0건이어도 1쪽이 있고 순번은 0–0', () => {
    expect(pageRange(0, 50, 1)).toEqual({ page: 1, pages: 1, skip: 0, from: 0, to: 0 })
    expect(pageRange(0, 50, 4)).toEqual({ page: 1, pages: 1, skip: 0, from: 0, to: 0 })
  })
})

describe('pageParam — 주소의 page 글자', () => {
  it('양의 정수만 받고 나머지는 1', () => {
    expect(pageParam('3')).toBe(3)
    expect(pageParam(undefined)).toBe(1)
    expect(pageParam('')).toBe(1)
    expect(pageParam('0')).toBe(1)
    expect(pageParam('-1')).toBe(1)
    expect(pageParam('2.5')).toBe(1)
    expect(pageParam('abc')).toBe(1)
  })
})

describe('pageNumbers — 페이지 이동 줄의 번호', () => {
  it('일곱 쪽 이하면 모두', () => {
    expect(pageNumbers(1, 1)).toEqual([1])
    expect(pageNumbers(2, 3)).toEqual([1, 2, 3])
    expect(pageNumbers(4, 7)).toEqual([1, 2, 3, 4, 5, 6, 7])
  })
  it('처음 · 끝 · 지금 앞뒤 둘, 사이가 비면 … 하나', () => {
    expect(pageNumbers(1, 20)).toEqual([1, 2, 3, null, 20])
    expect(pageNumbers(10, 20)).toEqual([1, null, 8, 9, 10, 11, 12, null, 20])
    expect(pageNumbers(20, 20)).toEqual([1, null, 18, 19, 20])
  })
  it('한 쪽만 빠지면 … 대신 그 번호를 보인다', () => {
    // 1 과 3 사이에 2 하나만 빠지면 "…" 보다 "2" 가 짧다
    expect(pageNumbers(5, 20)).toEqual([1, 2, 3, 4, 5, 6, 7, null, 20])
  })
})

describe('sizeParam — 한 쪽 건수(03-decisions 13-13)', () => {
  const SIZES = [10, 25, 50, 100, 250, 500] as const
  it('여섯 값은 그대로', () => {
    for (const n of SIZES) {
      expect(sizeParam(String(n), SIZES, 50)).toBe(n)
      expect(sizeParam(n, SIZES, 50)).toBe(n)
    }
  })
  it('목록에 없는 값은 기본 50 — 한 번에 전부 읽는 길을 막는다', () => {
    for (const v of ['7', '0', '-10', '100000', '50.5', 'abc', '', undefined]) expect(sizeParam(v, SIZES, 50)).toBe(50)
  })
})
