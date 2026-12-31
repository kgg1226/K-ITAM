import { describe, expect, it } from 'vitest'
import {
  queryRecord, queryText,
  appendKeep, decodeSelection, encodeSelection, filterCondition, filterSentence, nextFilterQuery, passes, pickMany, pickOp, toggled, type FilterLine,
} from './multi-filter'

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

  it('filterCondition — 건수 없이 고른 조건만(내보내기 "필터 조건(…)", 13-183). 문장과 같은 말이다', () => {
    const rows = [{ subject: '운영 상태', labels: ['초기화 필요'], op: 'or' as const }, { subject: '분류가', labels: ['노트북'], op: 'or' as const }]
    expect(filterCondition(rows)).toBe('운영 상태 초기화 필요 · AND 분류가 노트북')
    expect(filterSentence(rows, 3)).toBe(`${filterCondition(rows)} → 3건`)
    expect(filterCondition([{ labels: [], op: 'or' }])).toBeNull()
  })
})

describe('nextFilterQuery — 누를 때의 주소에서 다음 주소(리뷰 R-63 아)', () => {
  const STATE: FilterLine = { param: 'state', order: ['live', 'renew', 'terminated', 'archived'], overlappable: true }
  const q = (s: string) => new URLSearchParams(s)

  it('이 줄의 값만 바꾸고 다른 조건은 지금 주소 그대로, 쪽 번호는 버린다', () => {
    expect(nextFilterQuery(q('q=pixelwave&state=live&page=3&cycle=ANNUAL'), STATE, { kind: 'toggle', value: 'renew' }).toString())
      .toBe('q=pixelwave&cycle=ANNUAL&state=live&state=renew')
  })

  it('경합 — 화면이 "진행 중" 을 고른 채 그려져 있어도, 주소에서 이미 뺐으면 되살리지 않는다', () => {
    // 그린 때: state=live&state=renew&state=terminated. "진행 중" 을 빼 주소가 바뀐 직후, 화면은 아직 앞 상태다
    const now = q('state=renew&state=terminated')
    expect(nextFilterQuery(now, STATE, { kind: 'op', op: 'and' }).toString()).toBe('state=renew&state=terminated&stateOp=and')
  })

  it('"전체" 는 그 줄을 다 풀고, 다 풀면 묶음도 OR 로 돌아간다', () => {
    expect(nextFilterQuery(q('state=renew&stateOp=and&q=x'), STATE, { kind: 'clear' }).toString()).toBe('q=x')
    expect(nextFilterQuery(q('state=renew&stateOp=and'), STATE, { kind: 'toggle', value: 'renew' }).toString()).toBe('')
  })

  it('keepKeys 를 주면 서버 링크처럼 그 이름들만 들고 간다 — 예전 주소의 값(opStatus)은 버린다', () => {
    const STATUS_LINE: FilterLine = { param: 'status', order: ['IN_USE', 'LOST'], overlappable: true }
    expect(nextFilterQuery(q('opStatus=IN_USE&q=x&status=IN_USE'), STATUS_LINE, { kind: 'toggle', value: 'IN_USE' }, ['q', 'classId']).toString())
      .toBe('q=x')
  })

  it('잠근 줄은 AND 를 적지 않는다 · 모르는 값은 버린다', () => {
    const locked: FilterLine = { ...STATE, overlappable: false }
    expect(nextFilterQuery(q('state=live&state=nope'), locked, { kind: 'op', op: 'and' }).toString()).toBe('state=live')
  })

  it('기본이 있는 줄 — 비었으면 기본, emptyToken 이면 아무것도 고르지 않음(서버 링크와 같은 규칙)', () => {
    const VIEW: FilterLine = { param: 'view', order: ['check', 'admin'], overlappable: true, defaults: ['check'], emptyToken: 'all' }
    expect(decodeSelection(undefined, VIEW)).toEqual(['check'])
    expect(decodeSelection('all', VIEW)).toEqual([])
    // 기본(check)에서 check 를 빼면 아무것도 고르지 않음 → all
    expect(nextFilterQuery(q(''), VIEW, { kind: 'toggle', value: 'check' }).toString()).toBe('view=all')
    // 전체(all)에서 check 를 넣으면 기본과 같아 비운다
    expect(nextFilterQuery(q('view=all'), VIEW, { kind: 'toggle', value: 'check' }).toString()).toBe('')
    expect(nextFilterQuery(q(''), VIEW, { kind: 'toggle', value: 'admin' }).toString()).toBe('view=check&view=admin')
  })
})

describe('queryText · queryRecord — 주소의 글자 조건(03-decisions 13-425 ④ · 리뷰 R-382)', () => {
  it('같은 이름이 여럿이면 첫 값', () => {
    expect(queryText(['a', 'b'])).toBe('a')
    expect(queryRecord(new URLSearchParams('q=a&q=b'))).toEqual({ q: 'a' })
  })
  it('널 문자는 제거한다 — 남는 글자가 없으면 없는 조건', () => {
    expect(queryText('a\u0000b')).toBe('ab')
    expect(queryText('\u0000')).toBeUndefined()
    expect(queryRecord(new URLSearchParams('q=%00&cycle=ANNUAL'))).toEqual({ cycle: 'ANNUAL' })
  })
  it('빈 값 · 없는 값은 undefined', () => {
    expect(queryText('')).toBeUndefined()
    expect(queryText(undefined)).toBeUndefined()
    expect(queryText(null)).toBeUndefined()
    expect(queryText([])).toBeUndefined()
  })
})
