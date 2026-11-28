import { describe, expect, it } from 'vitest'
import { appendKeep, encodeSelection, filterSentence, passes, pickMany, pickOp, toggled } from './multi-filter'

// 필터 여러 개 고르기(03-decisions 13-7 · 13-9, R-36) — 줄 안 OR · AND, 잠근 줄, 줄 사이 AND, 예전 주소, 결과 문장
const STATUS = ['IN_USE', 'IN_STOCK', 'LOST'] as const

describe('pickMany — 주소의 값을 아는 값으로만', () => {
  it('예전 주소(값 하나)도 그대로 읽는다', () => {
    expect(pickMany('IN_USE', STATUS)).toEqual(['IN_USE'])
  })

  it('여럿은 아는 값의 순서로, 겹친 값은 하나로, 모르는 값 · 빈 값은 버린다', () => {
    expect(pickMany(['LOST', 'nope', '', 'IN_USE', 'LOST'], STATUS)).toEqual(['IN_USE', 'LOST'])
  })

  it('없으면 빈 목록 — 그 줄은 거르지 않는다', () => {
    expect(pickMany(undefined, STATUS)).toEqual([])
  })
})

describe('pickOp — 줄의 묶음', () => {
  it('겹칠 수 있는 줄은 and 면 AND, 없거나 모르는 값이면 OR', () => {
    expect(pickOp('and', true)).toBe('and')
    expect(pickOp(undefined, true)).toBe('or')
    expect(pickOp('xor', true)).toBe('or')
  })

  it('잠근 줄(값이 하나뿐인 줄)은 and 가 와도 OR', () => {
    expect(pickOp('and', false)).toBe('or')
  })
})

describe('passes — 한 건이 줄을 지나는가', () => {
  const asset = new Set(['IN_USE', 'LOST'])
  const has = (v: string) => asset.has(v)

  it('고른 것이 없으면 지난다', () => {
    expect(passes([], 'and', has)).toBe(true)
  })

  it('OR 는 하나라도 맞으면, AND 는 모두 맞아야 지난다', () => {
    expect(passes(['IN_STOCK', 'LOST'], 'or', has)).toBe(true)
    expect(passes(['IN_STOCK', 'LOST'], 'and', has)).toBe(false)
    expect(passes(['IN_USE', 'LOST'], 'and', has)).toBe(true)
  })

  it('줄 사이는 AND — 두 줄을 모두 지나야 남는다', () => {
    const rows = [
      { op: new Set(['IN_USE']), cls: 'notebook' },
      { op: new Set(['IN_USE', 'LOST']), cls: 'monitor' },
      { op: new Set(['IN_USE', 'LOST']), cls: 'notebook' },
    ]
    const kept = rows.filter((r) => passes(['IN_USE', 'LOST'], 'and', (v) => r.op.has(v)) && passes(['notebook'], 'or', (v) => r.cls === v))
    expect(kept).toEqual([rows[2]])
  })
})

describe('toggled — 버튼을 누를 때', () => {
  it('없으면 넣고 있으면 빼며, 순서는 버튼 순서', () => {
    expect(toggled(['LOST'], 'IN_USE', STATUS)).toEqual(['IN_USE', 'LOST'])
    expect(toggled(['IN_USE', 'LOST'], 'IN_USE', STATUS)).toEqual(['LOST'])
  })
})

describe('appendKeep — 다른 조건을 들고 간다', () => {
  it('값 목록은 이름을 되풀이하고, 뺄 이름 · 빈 값은 뺀다', () => {
    const q = appendKeep(new URLSearchParams(), { classId: ['a', 'b'], q: '', page: '3', size: '100' }, ['page'])
    expect(q.toString()).toBe('classId=a&classId=b&size=100')
  })
})

describe('encodeSelection — 주소에 적을 값', () => {
  it('기본이 없는 줄은 고른 값 그대로, 아무것도 없으면 비운다(= 전체)', () => {
    expect(encodeSelection(['ANNUAL', 'MONTHLY'])).toEqual(['ANNUAL', 'MONTHLY'])
    expect(encodeSelection([])).toEqual([])
  })

  it('기본이 있는 줄은 기본과 같으면 비우고, 다 풀면 emptyToken 을 적는다 — "기본" 과 "전체" 를 가른다', () => {
    const opts = { defaults: ['check'], emptyToken: 'all' }
    expect(encodeSelection(['check'], opts)).toEqual([])
    expect(encodeSelection([], opts)).toEqual(['all'])
    expect(encodeSelection(['check', 'admin'], opts)).toEqual(['check', 'admin'])
  })
})

describe('filterSentence — 표 위 한 줄', () => {
  it('줄 안은 고른 묶음, 줄 사이는 · AND, 끝에 건수 — AND · OR 그대로', () => {
    expect(filterSentence([
      { labels: ['확인 필요', '관리 전용'], op: 'and' },
      { subject: '상태가', labels: ['활성', '비활성'], op: 'or' },
    ], 1)).toBe('확인 필요 AND 관리 전용 · AND 상태가 활성 OR 비활성 → 1건')
  })

  it('고른 것이 없는 줄은 빼고, 하나도 없으면 문장이 없다', () => {
    expect(filterSentence([{ labels: ['사용 중'], op: 'or' }, { subject: '분류가', labels: [], op: 'or' }], 1234)).toBe('사용 중 → 1,234건')
    expect(filterSentence([{ labels: [], op: 'and' }], 0)).toBeNull()
  })
})
