import { describe, expect, it } from 'vitest'
import { childLevel, isValidCode, isValidKey, mergeAttrDefs, validateAttrValues } from './rules'
import type { AttrDefDto } from './dto'

const def = (o: Partial<AttrDefDto>): AttrDefDto => ({
  id: 'd', classId: 'c', key: 'k', label: '라벨', type: 'text',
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
