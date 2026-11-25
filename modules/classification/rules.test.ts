import { describe, expect, it } from 'vitest'
import {
  childLevel, diffAttrDefs, isEmptyAttrValue, isValidCode, isValidKey, mergeAttrDefs, planClassMove, reservedAttrError,
  subtreeOf, validateAttrValues, type ClassLink,
} from './rules'
import type { AttrDefDto } from './dto'

const def = (o: Partial<AttrDefDto>): AttrDefDto => ({
  id: 'd', classId: 'c', version: 0, key: 'k', label: '라벨', type: 'text',
  required: false, options: null, order: 0, inherited: false, ...o,
})

describe('코드와 키', () => {
  it('코드는 영문 대문자 2~4자다', () => {
    expect(isValidCode('NB')).toBe(true)
    expect(isValidCode('MOBI')).toBe(true)
    expect(isValidCode('N')).toBe(false)
    expect(isValidCode('NOTEB')).toBe(false)
    expect(isValidCode('nb')).toBe(false)
  })

  it('키는 영소문자로 시작하는 snake_case 다', () => {
    expect(isValidKey('cpu_core')).toBe(true)
    expect(isValidKey('Cpu')).toBe(false)
    expect(isValidKey('1cpu')).toBe(false)
  })
})

describe('예약 키 · 라벨 (02-data-model attr_def, 05-questions U9-1 (가))', () => {
  it('키는 밑줄을 빼고 소문자로 맞춰 비교한다 — snake_case 로 적은 고정 칸이 걸린다', () => {
    for (const k of ['asset_no', 'warranty_until', 'purchase_price', 'purchased_at', 'serial', 'name', 'model', 'cia_c', 'manager_id']) {
      expect(reservedAttrError({ key: k }), k).not.toBeNull()
    }
    expect(reservedAttrError({ key: 'cpu_core' })).toBeNull()
    expect(reservedAttrError({ key: 'serial_port' })).toBeNull()
  })

  it('라벨은 공백을 빼고 소문자로 맞춰 비교한다', () => {
    for (const l of ['보증 만료일', '보증만료일', ' 보증  만료일 ', 'os 제품', 'OS제품', '관리 책임자', '구매가', 'CIA 점수', '보안 등급']) {
      expect(reservedAttrError({ label: l }), l).not.toBeNull()
    }
    expect(reservedAttrError({ label: '보증 업체' })).toBeNull()
    expect(reservedAttrError({ label: '메모리' })).toBeNull()
  })

  it('넘긴 것만 본다 — 라벨만 고칠 때 키는 보지 않는다', () => {
    expect(reservedAttrError({ label: '메모리' })).toBeNull()
    expect(reservedAttrError({ key: 'ram', label: '이름' })).toMatch(/이름/)
  })
})

describe('단계', () => {
  it('부모가 없으면 대분류다', () => {
    expect(childLevel(null)).toBe(1)
  })

  it('3단계를 넘기지 못한다', () => {
    expect(childLevel(1)).toBe(2)
    expect(childLevel(2)).toBe(3)
    expect(() => childLevel(3)).toThrow()
  })
})

describe('속성 상속', () => {
  it('같은 키는 하위가 이긴다', () => {
    const merged = mergeAttrDefs(
      [[def({ classId: 'mid', key: 'ram', label: '상위 램' })],
       [def({ classId: 'leaf', key: 'ram', label: '하위 램' })]],
      'leaf',
    )
    expect(merged).toHaveLength(1)
    expect(merged[0].label).toBe('하위 램')
    expect(merged[0].inherited).toBe(false)
  })

  it('상위에서 온 정의는 inherited 로 표시된다', () => {
    const merged = mergeAttrDefs(
      [[def({ classId: 'mid', key: 'ram' })], [def({ classId: 'leaf', key: 'ssd' })]],
      'leaf',
    )
    expect(merged.find((d) => d.key === 'ram')!.inherited).toBe(true)
    expect(merged.find((d) => d.key === 'ssd')!.inherited).toBe(false)
  })
})

describe('값 검증', () => {
  it('필수 값이 비면 오류다', () => {
    expect(validateAttrValues([def({ required: true })], {})).toHaveLength(1)
  })

  it('select 는 목록 밖의 값을 거부한다', () => {
    const d = def({ type: 'select', options: ['A', 'B'] })
    expect(validateAttrValues([d], { k: 'A' })).toHaveLength(0)
    expect(validateAttrValues([d], { k: 'C' })).toHaveLength(1)
  })

  it('date 는 형식과 유효 날짜를 본다', () => {
    const d = def({ type: 'date' })
    expect(validateAttrValues([d], { k: '2026-01-31' })).toHaveLength(0)
    expect(validateAttrValues([d], { k: '2026-1-31' })).toHaveLength(1)
    expect(validateAttrValues([d], { k: '2026-02-31' })).toHaveLength(1)
  })

  it('정의에 없는 고아 키는 오류로 보지 않는다', () => {
    expect(validateAttrValues([def({ key: 'ram' })], { ram: 'x', 지워진키: 'y' })).toHaveLength(0)
  })
})

describe('값 검증 — 경계', () => {
  it('공백만 있는 값은 빈 값으로 본다', () => {
    expect(validateAttrValues([def({ required: true })], { k: '   ' })).toHaveLength(1)
  })

  it('무한대는 숫자로 보지 않는다', () => {
    const d = def({ type: 'number' })
    expect(validateAttrValues([d], { k: 0 })).toHaveLength(0)
    expect(validateAttrValues([d], { k: Infinity })).toHaveLength(1)
    expect(validateAttrValues([d], { k: -Infinity })).toHaveLength(1)
  })

  it('false 는 boolean 의 유효한 값이다', () => {
    expect(validateAttrValues([def({ type: 'boolean', required: true })], { k: false })).toHaveLength(0)
  })

  it('text 는 500자까지 받고 501자를 거부한다', () => {
    const d = def({ type: 'text' })
    expect(validateAttrValues([d], { k: 'a'.repeat(500) })).toHaveLength(0)
    expect(validateAttrValues([d], { k: 'a'.repeat(501) })).toHaveLength(1)
  })

  it('선택지가 빈 select 정의는 값 문제가 아니라 정의 문제로 알린다', () => {
    const errs = validateAttrValues([def({ type: 'select', options: [] })], { k: '8GB' })
    expect(errs[0]).toContain('속성 정의')
  })
})

describe('상속 표시 순서', () => {
  it('상위 단계가 먼저 오고, 같은 단계 안에서 order 순이다', () => {
    const merged = mergeAttrDefs(
      [
        [def({ classId: 'top', key: 'brand', order: 0 })],
        [def({ classId: 'mid', key: 'ram', order: 0 })],
        [def({ classId: 'leaf', key: 'aaa', order: 0 }), def({ classId: 'leaf', key: 'bbb', order: 1 })],
      ],
      'leaf',
    )
    expect(merged.map((d) => d.key)).toEqual(['brand', 'ram', 'aaa', 'bbb'])
  })

  it('하위가 같은 key 를 덮으면 하위 위치로 간다', () => {
    const merged = mergeAttrDefs(
      [
        [def({ classId: 'mid', key: 'ram', order: 0 })],
        [def({ classId: 'leaf', key: 'ssd', order: 0 }), def({ classId: 'leaf', key: 'ram', order: 1, label: '하위 램' })],
      ],
      'leaf',
    )
    expect(merged.map((d) => d.key)).toEqual(['ssd', 'ram'])
    expect(merged[1].label).toBe('하위 램')
    expect(merged[1].inherited).toBe(false)
  })
})

describe('분류 옮기기 계획(03-flows 20)', () => {
  // 대 A ─ 중 B ─ 소 C,  대 D ─ 중 E,  대 F
  const rows: ClassLink[] = [
    { id: 'A', parentId: null, level: 1 }, { id: 'B', parentId: 'A', level: 2 }, { id: 'C', parentId: 'B', level: 3 },
    { id: 'D', parentId: null, level: 1 }, { id: 'E', parentId: 'D', level: 2 },
    { id: 'F', parentId: null, level: 1 },
  ]

  it('하위 분류 전체를 옮기는 분류부터 모은다', () => {
    expect(subtreeOf(rows, 'A')).toEqual(['A', 'B', 'C'])
    expect(subtreeOf(rows, 'C')).toEqual(['C'])
  })

  it('중분류를 대분류로 올리면 하위도 한 단계 올라간다', () => {
    expect(planClassMove(rows, 'B', null)).toEqual({ ok: true, subtree: ['B', 'C'], fromLevel: 2, toLevel: 1, deepest: 2 })
  })

  it('다른 대분류 아래로 같은 단계로 옮긴다', () => {
    expect(planClassMove(rows, 'B', 'D')).toMatchObject({ ok: true, toLevel: 2, deepest: 3 })
  })

  it('하위까지 세어 3단계를 넘으면 막는다 — 대 A(중·소 포함)를 대 F 아래로', () => {
    expect(planClassMove(rows, 'A', 'F')).toEqual({ ok: false, reason: 'TOO_DEEP', deepest: 4 })
    // 하위가 없는 대분류는 내려갈 수 있다
    expect(planClassMove(rows, 'F', 'E')).toMatchObject({ ok: true, toLevel: 3, deepest: 3 })
  })

  it('자기 자신이나 자기 하위 아래로는 막는다', () => {
    expect(planClassMove(rows, 'A', 'A')).toEqual({ ok: false, reason: 'INTO_ITSELF' })
    expect(planClassMove(rows, 'A', 'C')).toEqual({ ok: false, reason: 'INTO_ITSELF' })
  })

  it('지금 상위와 같은 곳은 막는다 — 맨 위에서 맨 위도', () => {
    expect(planClassMove(rows, 'B', 'A')).toEqual({ ok: false, reason: 'SAME_PARENT' })
    expect(planClassMove(rows, 'F', null)).toEqual({ ok: false, reason: 'SAME_PARENT' })
  })
})

describe('옮기면 바뀌는 속성', () => {
  it('빠지는 것 · 새로 필수인 것 · 형식이 바뀌는 것을 가른다', () => {
    const before = [def({ key: 'ram' }), def({ key: 'os', required: false }), def({ key: 'size', type: 'number' })]
    const after = [def({ key: 'os', required: true }), def({ key: 'size', type: 'text' }), def({ key: 'tag', required: true })]
    const d = diffAttrDefs(before, after)
    expect(d.removed.map((x) => x.key)).toEqual(['ram'])
    expect(d.newlyRequired.map((x) => x.key)).toEqual(['os', 'tag'])
    expect(d.typeChanged.map((x) => [x.after.key, x.before.type, x.after.type])).toEqual([['size', 'number', 'text']])
  })

  it('이미 필수이던 속성은 새로 필수가 아니다', () => {
    expect(diffAttrDefs([def({ key: 'os', required: true })], [def({ key: 'os', required: true })]).newlyRequired).toEqual([])
  })

  it('빈 값은 속성 검증과 같은 기준이다 — 공백만 있는 글자도 비었다', () => {
    expect([undefined, null, '', '  '].map(isEmptyAttrValue)).toEqual([true, true, true, true])
    expect([0, false, 'a'].map(isEmptyAttrValue)).toEqual([false, false, false])
  })
})
