import { describe, expect, it } from 'vitest'
import { assignChoicesOf } from './rules'

type P = Parameters<typeof assignChoicesOf>[0][number]
const person = (id: string, status: P['status'], jobRoleId: string | null, jobRoleName: string | null = null): P => ({
  id, name: `사람 ${id}`, status, jobRoleId, jobRoleName,
})

describe('직무로 고르기 — 직무를 그룹으로 쓴다(03-flows 10 "여러 건을 한 번에")', () => {
  it('직무마다 재직자를 묶는다', () => {
    const c = assignChoicesOf([
      person('a', 'ACTIVE', 'r1', '개발'),
      person('b', 'ACTIVE', 'r1', '개발'),
      person('c', 'ACTIVE', 'r2', '디자인'),
    ])
    expect(c.jobRoles).toEqual([
      { jobRoleId: 'r1', name: '개발', activePersonIds: ['a', 'b'] },
      { jobRoleId: 'r2', name: '디자인', activePersonIds: ['c'] },
    ])
    expect(c.activeWithoutJobRole).toBe(0)
    expect(c.onLeave).toBe(0)
  })

  it('휴직자는 직무로 고르지 않고 수로 센다 — 이름으로는 고를 수 있다', () => {
    const c = assignChoicesOf([person('a', 'ACTIVE', 'r1', '개발'), person('b', 'ON_LEAVE', 'r1', '개발')])
    expect(c.jobRoles[0].activePersonIds).toEqual(['a'])
    expect(c.onLeave).toBe(1)
    expect(c.people.map((p) => p.id)).toEqual(['a', 'b'])
  })

  it('직무가 없는 재직자는 직무로 들어오지 않고 수로 센다', () => {
    const c = assignChoicesOf([person('a', 'ACTIVE', null), person('b', 'ACTIVE', 'r1', '개발')])
    expect(c.activeWithoutJobRole).toBe(1)
    expect(c.jobRoles.flatMap((r) => r.activePersonIds)).toEqual(['b'])
  })

  it('퇴사자는 어디에도 없다 — 계정을 줄 수 없다', () => {
    const c = assignChoicesOf([person('a', 'LEFT', 'r1', '개발'), person('b', 'LEFT', null)])
    expect(c.people).toEqual([])
    expect(c.jobRoles).toEqual([])
    expect(c.activeWithoutJobRole).toBe(0)
    expect(c.onLeave).toBe(0)
  })

  it('재직자가 없는 직무는 고를 거리에 오르지 않는다', () => {
    const c = assignChoicesOf([person('a', 'ON_LEAVE', 'r1', '개발')])
    expect(c.jobRoles).toEqual([])
  })

  it('직무는 이름 순이다', () => {
    const c = assignChoicesOf([
      person('a', 'ACTIVE', 'r3', '회계'),
      person('b', 'ACTIVE', 'r1', '개발'),
      person('c', 'ACTIVE', 'r2', '디자인'),
    ])
    expect(c.jobRoles.map((r) => r.name)).toEqual(['개발', '디자인', '회계'])
  })

  it('이메일은 담지 않는다 — 고르는 데 이름이면 된다(절대 규칙 2)', () => {
    const c = assignChoicesOf([{ ...person('a', 'ACTIVE', null), email: 'x@example.invalid' } as P])
    expect(Object.keys(c.people[0]).sort()).toEqual(['id', 'name'])
  })
})
