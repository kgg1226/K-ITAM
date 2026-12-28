import { describe, expect, it } from 'vitest'
import { EXCLUDED_PAGE_SIZE, excludedPageOf } from '../rules'

// 재무 개요 하드웨어 "계산 제외" 펼침 목록 한 쪽(03-decisions 13-363 · 리뷰 R-280)
const row = (i: number, missing: number, name = `자산${String(i).padStart(3, '0')}`) =>
  ({ id: `id-${String(i).padStart(3, '0')}`, name, missing: ['price', 'day', 'life'].slice(0, missing) })

describe('excludedPageOf', () => {
  it('접혀 있으면 줄 없이 범위도 없다', () => {
    expect(excludedPageOf([row(1, 1)], null)).toEqual({ excludedRows: [], excludedRange: null })
  })

  it('50건씩 — 쪽을 이어 붙이면 모두 한 번씩, 넘친 쪽 번호는 마지막 쪽', () => {
    const rows = Array.from({ length: 120 }, (_, i) => row(i, (i % 3) + 1))
    expect(EXCLUDED_PAGE_SIZE).toBe(50)
    const pages = [1, 2, 3].map((p) => excludedPageOf(rows, p))
    expect(pages.map((p) => p.excludedRows.length)).toEqual([50, 50, 20])
    expect(new Set(pages.flatMap((p) => p.excludedRows.map((r) => r.id))).size).toBe(120)
    expect(pages[2]!.excludedRange).toMatchObject({ page: 3, pages: 3, from: 101, to: 120 })
    expect(excludedPageOf(rows, 9).excludedRange).toMatchObject({ page: 3 })
  })

  it('빠진 항목이 적은 순, 같으면 이름 순, 같은 이름은 id 순', () => {
    const rows = [row(1, 3, '가'), row(2, 1, '다'), row(3, 1, '나'), row(5, 2, '가'), row(4, 1, '나')]
    expect(excludedPageOf(rows, 1).excludedRows.map((r) => r.id)).toEqual(['id-003', 'id-004', 'id-002', 'id-005', 'id-001'])
  })
})
