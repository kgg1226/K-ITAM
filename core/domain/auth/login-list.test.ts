import { describe, expect, it } from 'vitest'
import {
  LOGIN_LOCKED, LOGIN_SUPER, defaultAfterTransfer, filterLogins, lockedByTransfer, matchesLogin, sortLogins, type LoginListRow,
} from './login-list'

const row = (name: string, o: Partial<LoginListRow> = {}): LoginListRow => ({
  name, email: `${name}@example.com`, me: false, superadmin: false, groupIds: [], lock: null, ...o,
})
const rows = [
  row('나보통'),
  row('다차단', { lock: 'LEFT', groupIds: ['g1'] }),
  row('라그룹', { groupIds: ['g1', 'g2'] }),
  row('가최고', { superadmin: true, groupIds: ['g1'] }),
  row('하본인', { superadmin: true, me: true }),
]
const values = [LOGIN_SUPER, 'g1', 'g2', LOGIN_LOCKED]
const names = (r: readonly LoginListRow[]) => r.map((x) => x.name)

describe('로그인 계정 목록 — 필터 · 정렬(03-flows 22)', () => {
  it('본인 → 최고 관리자 → 차단되지 않은 계정 → 이름 순', () => {
    expect(names(sortLogins(rows))).toEqual(['하본인', '가최고', '나보통', '라그룹', '다차단'])
  })

  it('값마다 센 건수 — 최고 관리자는 이전 그룹이 남아 있어도 그룹 건수에 넣지 않는다', () => {
    const f = filterLogins(rows, { term: '', selected: [], op: 'or', values })
    expect(f.total).toBe(5)
    expect(f.counts).toEqual({ [LOGIN_SUPER]: 2, g1: 2, g2: 1, [LOGIN_LOCKED]: 1 })
    expect(f.rows).toHaveLength(5)
  })

  it('OR 는 하나라도, AND 는 모두 — 건수는 선택과 무관하다', () => {
    const or = filterLogins(rows, { term: '', selected: ['g2', LOGIN_LOCKED], op: 'or', values })
    expect(names(or.rows)).toEqual(['다차단', '라그룹'])
    const and = filterLogins(rows, { term: '', selected: ['g1', LOGIN_LOCKED], op: 'and', values })
    expect(names(and.rows)).toEqual(['다차단'])
    expect(and.counts).toEqual(or.counts)
  })

  it('검색어는 이름 · 이메일의 일부 — 대소문자를 구분하지 않고, 건수도 검색 결과 안에서 센다', () => {
    expect(matchesLogin({ name: 'Admin', email: 'a@example.com' }, ' admin ')).toBe(true)
    expect(matchesLogin({ name: '홍길동', email: 'Hong@example.com' }, 'hong@')).toBe(true)
    expect(matchesLogin({ name: '홍길동', email: 'hong@example.com' }, '김')).toBe(false)
    const f = filterLogins(rows, { term: '최고', selected: [], op: 'or', values })
    expect(f.total).toBe(1)
    expect(f.counts[LOGIN_SUPER]).toBe(1)
    expect(f.counts.g1).toBe(0)
  })
})

describe('이관한 뒤 내 권한의 처음 값', () => {
  const groups = [{ id: 'g1' }, { id: 'g2' }]
  it('최고 관리자가 되기 전의 그룹 → 목록의 첫 그룹 → 권한 없음', () => {
    expect(defaultAfterTransfer(['g2'], groups)).toEqual({ kind: 'GROUP', groupId: 'g2' })
    expect(defaultAfterTransfer([], groups)).toEqual({ kind: 'GROUP', groupId: 'g1' })
    expect(defaultAfterTransfer([], [])).toEqual({ kind: 'NONE' })
  })
})

describe('이관하면 차단되는 계정', () => {
  const r = (name: string, o: Partial<LoginListRow & { linked: boolean }>) => ({ ...row(name, { superadmin: true, ...o }), linked: o.linked ?? false })
  it('임직원과 연결되지 않은 최고 관리자만 — 이미 차단된 계정과 일반 계정은 세지 않는다', () => {
    expect(lockedByTransfer([r('나', { me: true }), r('둘', {}), r('셋', { lock: 'OTHER' }), r('넷', { linked: true }), r('다섯', { superadmin: false })]))
      .toEqual({ mine: true, others: 1 })
    expect(lockedByTransfer([r('나', { me: true, linked: true }), r('둘', {})])).toEqual({ mine: false, others: 1 })
  })
})
