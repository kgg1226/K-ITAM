import { describe, expect, it } from 'vitest'
import { splitFilterItems, type StatusItem } from './filter-items'

// 필터 버튼의 0건 접기(03-decisions 13-2 — 자산 목록). 0건인 버튼은 ⋯ 안으로, 고른 버튼은 0건이어도 줄에 남는다.
const items: StatusItem[] = [
  { value: null, label: '전체', count: 24 },
  { value: 'IN_USE', label: '사용 중', count: 17 },
  { value: 'IN_STOCK', label: '재고', count: 7 },
  { value: 'REPAIR', label: '수리 중', count: 0 },
  { value: 'LOST', label: '분실', count: 0 },
  { value: 'DISPOSED', label: '폐기', count: 0 },
]
const values = (xs: StatusItem[]) => xs.map((x) => x.value)

describe('splitFilterItems — 0건 버튼을 ⋯ 안으로', () => {
  it('0건 버튼은 순서를 지킨 채 ⋯ 안으로 가고 나머지는 줄에 남는다', () => {
    const { shown, folded } = splitFilterItems(items, [], true)
    expect(values(shown)).toEqual([null, 'IN_USE', 'IN_STOCK'])
    expect(values(folded)).toEqual(['REPAIR', 'LOST', 'DISPOSED'])
  })

  it('고른 버튼은 0건이어도 줄에 남는다 — 무엇으로 걸렀는지가 사라지지 않게', () => {
    const { shown, folded } = splitFilterItems(items, ['LOST'], true)
    expect(values(shown)).toEqual([null, 'IN_USE', 'IN_STOCK', 'LOST'])
    expect(values(folded)).toEqual(['REPAIR', 'DISPOSED'])
  })

  it('여럿 고르면 고른 것 모두 남는다(R-36)', () => {
    const { shown, folded } = splitFilterItems(items, ['LOST', 'REPAIR'], true)
    expect(values(shown)).toEqual([null, 'IN_USE', 'IN_STOCK', 'REPAIR', 'LOST'])
    expect(values(folded)).toEqual(['DISPOSED'])
  })

  it('"전체" 는 0건이어도 접지 않는다', () => {
    const empty = items.map((x) => ({ ...x, count: 0 }))
    expect(values(splitFilterItems(empty, [], true).shown)).toEqual([null])
  })

  it('접지 않는 화면은 모두 줄에 둔다(0건 접기는 자산 목록만)', () => {
    const { shown, folded } = splitFilterItems(items, [], false)
    expect(shown).toHaveLength(items.length)
    expect(folded).toEqual([])
  })

  it('0건이 없으면 ⋯ 가 비어 그리지 않는다', () => {
    const full = items.map((x) => ({ ...x, count: 3 }))
    expect(splitFilterItems(full, [], true).folded).toEqual([])
  })
})
