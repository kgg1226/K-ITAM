import { describe, expect, it } from 'vitest'
import { childLevel, isValidCode, isValidKey, mergeAttrDefs, validateAttrValues } from './rules'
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
