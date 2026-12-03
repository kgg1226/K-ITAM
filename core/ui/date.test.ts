import { describe, expect, it } from 'vitest'
import { parseDateInput, showDate, showDatesIn } from './date'

// 화면 날짜 표기 · 입력 하나(03-decisions 9-5, step-U U-12a). DB · API · CSV 는 ISO 그대로이고 화면에서만 바꾼다.
describe('showDate — 화면 날짜는 yyyy/mm/dd', () => {
  it('날짜 · 달 · 한국 시각 문자열', () => {
    expect(showDate('2026-11-25')).toBe('2026/11/25')
    expect(showDate('2026-11')).toBe('2026/11')
    expect(showDate('2026-11-25 14:01')).toBe('2026/11/25 14:01')
    expect(showDate('2026-11-25 14:01', { time: false })).toBe('2026/11/25')
  })

  it('저장 시각(UTC)은 한국 시각으로 — 09시 전 UTC 가 전날로 보이지 않는다', () => {
    expect(showDate('2026-11-24T16:30:00.000Z')).toBe('2026/11/25 01:30')
    expect(showDate('2026-11-24T16:30:00.000Z', { time: false })).toBe('2026/11/25')
  })

  it('비었으면 —, 다른 빈 글자를 줄 수 있다', () => {
    expect(showDate(null)).toBe('—')
    expect(showDate(undefined)).toBe('—')
    expect(showDate('')).toBe('—')
    expect(showDate(null, { empty: '' })).toBe('')
  })

  it('읽을 수 없는 글자는 그대로 — 지어내지 않는다', () => {
    expect(showDate('곧')).toBe('곧')
    expect(showDate('2026/11/25')).toBe('2026/11/25')
  })
})

describe('parseDateInput — 입력 칸의 글자를 ISO 로', () => {
  it('2026/11/25 · 2026-11-25 · 2026.11.25 · 20261125 · 한 자리 달 · 날', () => {
    for (const t of ['2026/11/25', '2026-11-25', '2026.11.25', '20261125', ' 2026/11/25 ']) {
      expect(parseDateInput(t), t).toBe('2026-11-25')
    }
    expect(parseDateInput('2026/1/5')).toBe('2026-01-05')
  })

  it('없는 날 · 모양이 틀리면 null, 비었으면 빈 글자', () => {
    expect(parseDateInput('2026/02/30')).toBeNull()
    expect(parseDateInput('2026/13/01')).toBeNull()
    expect(parseDateInput('11/25/2026')).toBeNull()
    expect(parseDateInput('')).toBe('')
  })

  it('달 칸은 2026/11 꼴', () => {
    expect(parseDateInput('2026/11', { month: true })).toBe('2026-11')
    expect(parseDateInput('2026-1', { month: true })).toBe('2026-01')
    expect(parseDateInput('202611', { month: true })).toBe('2026-11')
    expect(parseDateInput('2026/13', { month: true })).toBeNull()
  })
})

// 저장된 문구 속 날짜(03-decisions 13-174 ④, 리뷰 R-85 다) — 비용 행 메모는 ISO 로 저장되고 보일 때만 바뀐다
describe('showDatesIn — 글 속의 ISO 날짜만 yyyy/mm/dd', () => {
  it('중도 해지 메모', () => {
    expect(showDatesIn('중도 해지 (2026-12-03)')).toBe('중도 해지 (2026/12/03)')
  })
  it('날짜가 둘이면 둘 다, 날짜가 없으면 그대로', () => {
    expect(showDatesIn('2026-01-01 ~ 2026-12-31 조정')).toBe('2026/01/01 ~ 2026/12/31 조정')
    expect(showDatesIn('카드 결제 분할')).toBe('카드 결제 분할')
    expect(showDatesIn('')).toBe('')
  })
  it('시각이 붙은 값 · 더 긴 숫자의 일부 · 달은 건드리지 않는다', () => {
    expect(showDatesIn('2026-12-03T05:01:00.000Z')).toBe('2026-12-03T05:01:00.000Z')
    expect(showDatesIn('번호 12026-12-031')).toBe('번호 12026-12-031')
    expect(showDatesIn('2026-12 정산')).toBe('2026-12 정산')
  })
})
