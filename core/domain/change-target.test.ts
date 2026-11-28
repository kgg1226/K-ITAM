import { describe, expect, it } from 'vitest'
import { changeTarget } from './change-target'

const id = '0b6f2a1e-3c4d-4e5f-8a9b-0c1d2e3f4a5b'

describe('changeTarget — 변경 이력 대상 하나만 거르기(03-decisions 13-24)', () => {
  it('종류 하나 · uuid 하나면 그 대상으로 거른다', () => {
    expect(changeTarget('person', id)).toEqual({ entity: 'person', entityId: id, label: '임직원 한 명' })
    expect(changeTarget(['person'], [id.toUpperCase()])).toEqual({ entity: 'person', entityId: id, label: '임직원 한 명' })
  })

  it('모르는 종류 · 틀린 id · 여럿 · 없음은 거르지 않는다(전체를 보인다)', () => {
    expect(changeTarget('classification', id)).toBeNull()
    expect(changeTarget('__proto__', id)).toBeNull()
    expect(changeTarget('person', 'not-a-uuid')).toBeNull()
    expect(changeTarget('person', `${id}' or 1=1`)).toBeNull()
    expect(changeTarget(['person', 'org'], id)).toBeNull()
    expect(changeTarget('person', [id, id])).toBeNull()
    expect(changeTarget(undefined, id)).toBeNull()
    expect(changeTarget('person', undefined)).toBeNull()
  })
})
