import { describe, expect, it } from 'vitest'
import {
  CHIP_ALL, CHIP_NO_PLAN, CHIP_SHARED, SOFTWARE_ACCOUNT_PAGE_SIZE, accountChipCounts, assignChoicesOf, filterSoftwareAccounts, pickAccountChip,
  planBody,
} from './rules'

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

describe('소프트웨어 상세의 계정 목록 — 플랜 칩 · 검색(03-decisions 13-64, 리뷰 R-37)', () => {
  const row = (id: string, planId: string | null, name: string | null, loginId: string | null, shared = false) => ({
    id, planId, isShared: shared, personName: shared ? null : name, sharedAccountResponsibleName: shared ? name : null, loginId,
  })
  const rows = [
    row('a1', 'pro', '김지원', 'jiwon@example.com'),
    row('a2', 'pro', '이서연', 'Seoyeon@example.com'),
    row('a3', 'org', '정하준', null),
    row('a4', null, '관리 담당', 'root'),
    row('a5', 'pro', '박책임', 'design-shared', true),
  ]
  const plans = ['pro', 'org', 'starter']

  it('20명씩 나눈다', () => {
    expect(SOFTWARE_ACCOUNT_PAGE_SIZE).toBe(20)
  })

  it('칩은 겹치지 않는다 — 공용은 플랜이 있어도 "공용" 에만, 계정 없는 플랜은 0, 합이 전체', () => {
    const c = accountChipCounts(rows, plans)
    expect(c).toEqual({ all: 5, shared: 1, noPlan: 1, byPlan: { pro: 2, org: 1, starter: 0 } })
    expect(c.shared + c.noPlan + Object.values(c.byPlan).reduce((s, n) => s + n, 0)).toBe(c.all)
  })

  it('주소의 칩 — 이 소프트웨어의 플랜 · shared · none 만 받고 그 밖은 전체', () => {
    expect(pickAccountChip('pro', plans)).toBe('pro')
    expect(pickAccountChip(CHIP_SHARED, plans)).toBe(CHIP_SHARED)
    expect(pickAccountChip(CHIP_NO_PLAN, plans)).toBe(CHIP_NO_PLAN)
    for (const v of [undefined, '', 'other-plan', 'ALL']) expect(pickAccountChip(v, plans)).toBe(CHIP_ALL)
  })

  it('칩으로 거른다 — 플랜 칩은 그 플랜의 개인 계정만', () => {
    const ids = (chip: string, q = '') => filterSoftwareAccounts(rows, chip, q).map((r) => r.id)
    expect(ids(CHIP_ALL)).toEqual(['a1', 'a2', 'a3', 'a4', 'a5'])
    expect(ids('pro')).toEqual(['a1', 'a2'])
    expect(ids('starter')).toEqual([])
    expect(ids(CHIP_NO_PLAN)).toEqual(['a4'])
    expect(ids(CHIP_SHARED)).toEqual(['a5'])
  })

  it('검색 — 이름 · 로그인 아이디에 대소문자 없이, 공용 계정은 관리 책임자 이름. 칩과 함께 걸린다', () => {
    const ids = (chip: string, q: string) => filterSoftwareAccounts(rows, chip, q).map((r) => r.id)
    expect(ids(CHIP_ALL, '서연')).toEqual(['a2'])
    expect(ids(CHIP_ALL, 'SEOYEON')).toEqual(['a2'])
    expect(ids(CHIP_ALL, 'example.com')).toEqual(['a1', 'a2'])
    expect(ids(CHIP_ALL, '박책임')).toEqual(['a5'])
    expect(ids(CHIP_ALL, 'shared')).toEqual(['a5'])
    expect(ids('org', '지원')).toEqual([])
    expect(ids(CHIP_ALL, '   ')).toHaveLength(5)
  })

  it('가려져 오지 않은 이름 · 로그인 아이디로는 찾아지지 않는다', () => {
    const hidden = [{ id: 'h', planId: 'pro', isShared: false, personName: null, sharedAccountResponsibleName: null }]
    expect(filterSoftwareAccounts(hidden, CHIP_ALL, '김')).toEqual([])
    expect(filterSoftwareAccounts(hidden, CHIP_ALL, '')).toHaveLength(1)
  })
})

describe('플랜 칸이 보내는 본문 — 좌석 상한 · 단가와 단가 기준의 짝(리뷰 R-37)', () => {
  const f = { name: ' Enterprise ', seatTotal: '5', unitPrice: '270000', currency: 'KRW', unitPriceMonths: 3 }

  it('좌석 상한을 비우면 null(무제한) — 0 과 다르다', () => {
    expect(planBody({ ...f, seatTotal: '' }, { showPrice: true, editing: false }).seatTotal).toBeNull()
    expect(planBody({ ...f, seatTotal: '0' }, { showPrice: true, editing: false }).seatTotal).toBe(0)
  })

  it('단가가 있으면 통화 · 단가 기준을 함께 보낸다', () => {
    expect(planBody(f, { showPrice: true, editing: false })).toEqual({
      name: 'Enterprise', seatTotal: 5, unitPrice: '270000', currency: 'KRW', unitPriceMonths: 3,
    })
  })

  it('단가를 비우면 통화 · 단가 기준도 비운다 — 짝이다', () => {
    expect(planBody({ ...f, unitPrice: '  ' }, { showPrice: true, editing: true })).toEqual({
      name: 'Enterprise', seatTotal: 5, unitPrice: null, currency: null, unitPriceMonths: null,
    })
  })

  it('단가 칸이 숨김인 사람이 고칠 때는 단가 칸들을 보내지 않는다 — 볼 수 없는 단가를 지우지 않게', () => {
    const body = planBody({ ...f, unitPrice: '', currency: 'KRW' }, { showPrice: false, editing: true })
    expect(body).toEqual({ name: 'Enterprise', seatTotal: 5 })
    expect('unitPrice' in body).toBe(false)
    expect('unitPriceMonths' in body).toBe(false)
  })

  it('단가 칸이 숨김인 사람이 새로 만들 때는 api 가 요구하는 칸을 null 로 보낸다', () => {
    expect(planBody({ ...f, unitPrice: '' }, { showPrice: false, editing: false })).toEqual({
      name: 'Enterprise', seatTotal: 5, unitPrice: null, currency: null,
    })
  })
})
