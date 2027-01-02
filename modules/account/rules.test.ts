import { describe, expect, it } from 'vitest'
import { seatOverAfter } from '@/core/domain/seat'
import { JOB_DEFAULT_MAX_ITEMS, countSoftwareReviews, isSoftwareReviewResult, parseJobDefaultItems, reviewDayError, reviewFilterOf, seatDeleteLine, seatStatusOf, softwareSeatSkuOf } from './rules'
import { ko } from './locales/ko'
import {
  CHIP_ALL, CHIP_NO_PLAN, CHIP_SHARED, SOFTWARE_ACCOUNT_PAGE_SIZE, accountChipCounts, accountPool, assignChoicesOf, filterSoftwareAccounts,
  PLAN_ORDER_KEYS, leaveAccountsOf, leaveSharedOf, livePicks, pickAccountChip, pickByJobRole, planBody,
  softwareDeleteBlocked,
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
  })

  it('직무가 없는 재직자는 직무로 들어오지 않고 수로 센다', () => {
    const c = assignChoicesOf([person('a', 'ACTIVE', null), person('b', 'ACTIVE', 'r1', '개발')])
    expect(c.activeWithoutJobRole).toBe(1)
    expect(c.jobRoles.flatMap((r) => r.activePersonIds)).toEqual(['b'])
  })

  it('퇴사자는 어디에도 없다 — 계정을 줄 수 없다', () => {
    const c = assignChoicesOf([person('a', 'LEFT', 'r1', '개발'), person('b', 'LEFT', null)])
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

  it('사람 목록은 싣지 않는다 — 할당 칸이 검색으로 찾는다(13-367 ⑤, 13-329)', () => {
    const c = assignChoicesOf([person('a', 'ACTIVE', null), person('b', 'ON_LEAVE', 'r1', '개발')])
    expect(Object.keys(c).sort()).toEqual(['activeWithoutJobRole', 'jobRoles', 'onLeave'])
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

describe('쪽을 넘는 선택 · 직무로 고르기 — 가벼운 목록(03-decisions 13-82, 리뷰 R-37)', () => {
  // 화면이 받는 계정 줄에는 이름 · 로그인 아이디 · 이메일이 함께 있다 — 가벼운 목록으로는 따라가지 않아야 한다
  const full = (id: string, personId: string | null, planId: string | null, o: { shared?: boolean; status?: string } = {}) => ({
    id, personId, planId, version: 3, isShared: o.shared ?? false, status: o.status ?? 'ACTIVE',
    personName: '김지원', personEmail: 'jiwon@example.com', loginId: 'jiwon@example.com', sharedAccountResponsibleName: null,
  })
  const rows = [
    full('a1', 'p1', 'pro'),
    full('a2', 'p2', 'pro'),
    full('a3', 'p1', 'org'), // 한 사람이 계정 둘
    full('a4', 'p3', null),
    full('a5', null, 'pro', { shared: true }),
    full('a6', 'p4', 'pro', { status: 'RELEASED' }),
    full('a7', 'p5', 'pro', { status: 'SUSPENDED' }),
  ]

  it('고를 수 있는 계정만 — 공용 · 해제된 계정은 빠지고, 비활성 계정은 든다(표의 체크칸과 같은 판정)', () => {
    expect(accountPool(rows).map((a) => a.id)).toEqual(['a1', 'a2', 'a3', 'a4', 'a7'])
  })

  it('네 칸만 옮긴다 — 이름 · 로그인 아이디 · 이메일이 따라가지 않는다', () => {
    for (const a of accountPool(rows)) expect(Object.keys(a).sort()).toEqual(['id', 'personId', 'planId', 'version'])
    expect(JSON.stringify(accountPool(rows))).not.toMatch(/김지원|example\.com/)
    expect(accountPool(rows)[0]).toEqual({ id: 'a1', personId: 'p1', planId: 'pro', version: 3 })
  })

  it('직무로 고르기 — 그 직무 재직자의 계정 전부(한 사람의 계정 둘 다), 재직자가 아닌 사람의 계정은 빠진다', () => {
    const pool = accountPool(rows)
    expect(pickByJobRole(pool, ['p1', 'p3'])).toEqual(['a1', 'a3', 'a4'])
    expect(pickByJobRole(pool, ['p4'])).toEqual([]) // 해제된 계정뿐인 사람
    expect(pickByJobRole(pool, [])).toEqual([])
  })

  it('고른 것 가운데 지금 목록에 있는 것만 — 다른 쪽의 것은 따로 세고, 목록에서 빠진 계정은 떨어진다', () => {
    const pool = accountPool(rows)
    // 지금 쪽에 a1 · a2 가 보인다. a3 · a4 는 다른 페이지, a9 는 그사이 해제돼 목록에 없다
    expect(livePicks(['a3', 'a1', 'a9', 'a4'], pool, ['a1', 'a2'])).toEqual({ ids: ['a3', 'a1', 'a4'], elsewhere: 2 })
    expect(livePicks(['a1'], pool, ['a1', 'a2'])).toEqual({ ids: ['a1'], elsewhere: 0 })
    expect(livePicks([], pool, ['a1'])).toEqual({ ids: [], elsewhere: 0 })
  })

  it('가벼운 목록이 없는 표(계정 관리)는 지금 표의 줄이 전부다 — 다른 쪽이 없다', () => {
    expect(livePicks(['a1', 'a6', 'zz'], rows, rows.map((r) => r.id))).toEqual({ ids: ['a1', 'a6'], elsewhere: 0 })
  })
})

describe('플랜 칸이 보내는 본문 — 시트 상한 · 단가와 단가 기준의 짝(리뷰 R-37)', () => {
  const f = { name: ' Enterprise ', seatTotal: '5', unitPrice: '270000', currency: 'KRW', unitPriceMonths: 3 }

  it('시트 상한을 비우면 null(무제한) — 0 과 다르다', () => {
    expect(planBody({ ...f, seatTotal: '' }, { showPrice: true, editing: false }).seatTotal).toBeNull()
    expect(planBody({ ...f, seatTotal: '0' }, { showPrice: true, editing: false }).seatTotal).toBe(0)
  })

  // 13-440 · 리뷰 R-401 — 수정 전에는 Number('abc') 가 NaN 이고 JSON 에서 null(무제한)로 저장됐다
  it('시트 상한 · 단가는 표시 형식을 해석하고, 해석할 수 없는 시트 수를 무제한으로 바꾸지 않는다', () => {
    const o = { showPrice: true, editing: false }
    expect(planBody({ ...f, seatTotal: '1,000' }, o).seatTotal).toBe(1000)
    expect(planBody({ ...f, seatTotal: 'abc' }, o).seatTotal).toBe('abc')
    expect(planBody({ ...f, unitPrice: '₩270,000' }, o).unitPrice).toBe('270000')
    expect(planBody({ ...f, currency: 'USD', unitPrice: '$1,234.50' }, o).unitPrice).toBe('1234.50')
    expect(planBody({ ...f, currency: 'USD', unitPrice: '₩1,200' }, o).unitPrice).toBe('₩1,200')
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

  it('고칠 때 예전에 받은 목록 밖 통화를 그대로 두면 통화를 보내지 않는다 — 저장된 통화를 바꾸지 않고 막히지도 않게(R-90 라)', () => {
    const body = planBody({ ...f, currency: 'ABC' }, { showPrice: true, editing: true, currencyWas: 'ABC' })
    expect(body).toEqual({ name: 'Enterprise', seatTotal: 5, unitPrice: '270000', unitPriceMonths: 3 })
    expect('currency' in body).toBe(false)
  })

  it('목록 안 통화로 바꾸면 보낸다 · 목록 안 통화는 그대로여도 예전처럼 보낸다 · 새로 만들 때는 늘 보낸다', () => {
    expect(planBody({ ...f, currency: 'USD' }, { showPrice: true, editing: true, currencyWas: 'ABC' }).currency).toBe('USD')
    expect(planBody(f, { showPrice: true, editing: true, currencyWas: 'KRW' }).currency).toBe('KRW')
    expect(planBody({ ...f, currency: 'ABC' }, { showPrice: true, editing: false, currencyWas: 'ABC' }).currency).toBe('ABC')
  })
})

describe('플랜의 순서 — 순서 값 → 먼저 만든 것 → id, 이름은 보지 않는다(03-decisions 13-176 ②, 리뷰 R-90 가)', () => {
  it('열쇠 셋이 이 차례다 — 같은 순서 값이면 먼저 만든 플랜이 앞(플랜을 더해도 "첫 플랜" 이 그대로)', () => {
    expect(PLAN_ORDER_KEYS).toEqual(['order', 'createdAt', 'id'])
    expect(PLAN_ORDER_KEYS).not.toContain('name')
  })
})

describe('소프트웨어 삭제가 막히는 까닭 — 걸린 것만 한 문장에(03-decisions 13-176 ⑦, 리뷰 R-90 다)', () => {
  const none = { plans: 0, accounts: 0, requests: 0, jobDefaults: 0, contractTargets: 0, pastCost: 0 }

  it('모두 걸리면 모두 한 문장에 — 이 차례로(요청 · 직무 기본은 13-428 ⑥ · 리뷰 R-386)', () => {
    expect(softwareDeleteBlocked({ plans: 2, accounts: 3, requests: 5, jobDefaults: 1, contractTargets: 1, pastCost: 4 }))
      .toBe('삭제할 수 없습니다 — 플랜 2개 · 계정 3개 · 요청 5건 · 직무 기본 1개 · 계약 대상 · 비용 기록')
  })

  it('걸린 것만 — 계정 · 계약 대상', () => {
    expect(softwareDeleteBlocked({ ...none, accounts: 1, contractTargets: 2 })).toBe('삭제할 수 없습니다 — 계정 1개 · 계약 대상')
    expect(softwareDeleteBlocked({ ...none, pastCost: 1 })).toBe('삭제할 수 없습니다 — 비용 기록')
  })

  it('걸린 것이 없으면 null — 지운다', () => {
    expect(softwareDeleteBlocked(none)).toBeNull()
  })

  it('삭제 칸 설명은 거절 이유를 모두 적는다', () => {
    expect(ko.deleteSoftwareHelp).toBe('플랜 · 계정 · 요청 · 직무 기본 · 계약 대상 · 비용 기록이 없는 소프트웨어만 삭제할 수 있습니다. 복원할 수 없습니다.')
  })
})

describe('시트 상한 줄의 뜻(03-decisions 13-222 ⑩ · 13-223, 리뷰 R-123)', () => {
  it('화면은 "{플랜} {사용}/{상한}" 숫자만 붉게 — 같은 뜻을 aria-label · 서버 거절 문구가 한 문구로 말한다', () => {
    expect(ko.seatCapLabel('Organization', 3, 3)).toBe('Organization 시트 3/3, 상한 초과로 할당 불가')
    expect(ko.seatAdd).toBe('시트 추가')
  })

  it('넘는지는 seatOverAfter 하나 — 딱 채움은 넘지 않음, 1 넘김 · 이미 넘긴 플랜은 넘음, 상한 없음 · 시트를 쓰지 않는 할당은 넘지 않음', () => {
    expect(seatOverAfter(2, 3, 1)).toBeNull()
    expect(seatOverAfter(3, 3, 1)).toMatchObject({ used: 3, total: 3 })
    expect(seatOverAfter(8, 10, 3)).toMatchObject({ used: 8, total: 10, over: 1 })
    expect(seatOverAfter(11, 10, 1)).toMatchObject({ used: 11, total: 10 })
    expect(seatOverAfter(50, null, 1)).toBeNull()
    expect(seatOverAfter(11, 10, 0)).toBeNull()
  })
})

describe('직무 추가 칸이 보낸 기본 라이선스의 모양(03-decisions 13-93, 리뷰 R-42)', () => {
  const A = '11111111-1111-4111-8111-111111111111'
  const B = '22222222-2222-4222-8222-222222222222'

  it('값이 없거나 빈 목록이면 고른 것이 없다', () => {
    expect(parseJobDefaultItems(undefined)).toEqual([])
    expect(parseJobDefaultItems(null)).toEqual([])
    expect(parseJobDefaultItems([])).toEqual([])
  })

  it('소프트웨어 id 와 플랜 id(없으면 첫 플랜 — null)만 읽는다', () => {
    expect(parseJobDefaultItems([{ softwareId: A, planId: B }, { softwareId: B, planId: null }, { softwareId: A }])).toEqual([
      { softwareId: A, planId: B }, { softwareId: B, planId: null }, { softwareId: A, planId: null },
    ])
  })

  it('모양이 틀리면 null — 목록이 아님 · 다른 열쇠 · uuid 아님 · 줄이 객체가 아님', () => {
    for (const v of ['Sketchline', { softwareId: A }, [{ softwareId: A, planId: null, isAdmin: true }], [{ softwareId: 'sketchline' }],
      [{ softwareId: A, planId: 'pro' }], [{ softwareId: A, planId: 3 }], [A], [null], [[A]]]) {
      expect(parseJobDefaultItems(v), JSON.stringify(v)).toBeNull()
    }
  })

  it('터무니없이 긴 목록은 등록된 수와 견주기 전에 버린다', () => {
    const many = Array.from({ length: JOB_DEFAULT_MAX_ITEMS + 1 }, () => ({ softwareId: A, planId: null }))
    expect(parseJobDefaultItems(many)).toBeNull()
    expect(parseJobDefaultItems(many.slice(1))).toHaveLength(JOB_DEFAULT_MAX_ITEMS)
  })
})

describe('퇴사 정리 상자의 해제할 계정 · 맡은 공용 계정(03-decisions 13-161 · 리뷰 R-68)', () => {
  const rows = [
    { id: 'active', isShared: false, status: 'ACTIVE' as const },
    { id: 'suspended', isShared: false, status: 'SUSPENDED' as const },
    { id: 'released', isShared: false, status: 'RELEASED' as const },
    { id: 'shared', isShared: true, status: 'ACTIVE' as const },
    { id: 'shared-off', isShared: true, status: 'SUSPENDED' as const },
    { id: 'shared-released', isShared: true, status: 'RELEASED' as const },
  ]

  it('해제할 계정 — 해제된 계정은 빠지고 비활성(정지) 계정은 든다. 공용 계정은 사용자가 없어 빠진다', () => {
    expect(leaveAccountsOf(rows).map((r) => r.id)).toEqual(['active', 'suspended'])
  })

  it('맡은 공용 계정 — 해제 전 공용 계정만(비활성 포함)', () => {
    expect(leaveSharedOf(rows).map((r) => r.id)).toEqual(['shared', 'shared-off'])
  })
})

describe('도입 보안 검토(03-flows 35 · 리뷰 R-239)', () => {
  it('검토일 — 형식 · 미래 날짜', () => {
    expect(reviewDayError('2026-12-20', '2026-12-20')).toBeNull()
    expect(reviewDayError('2026-12-21', '2026-12-20')).toBe('future')
    expect(reviewDayError('2026-02-30', '2026-12-20')).toBe('shape')
    expect(reviewDayError('2026/12/01', '2026-12-20')).toBe('shape')
  })
  it('필터 값 · 결론 · 건수', () => {
    expect(reviewFilterOf('none')).toBe('none')
    expect(reviewFilterOf('APPROVED')).toBeUndefined()
    expect(isSoftwareReviewResult('ON_HOLD')).toBe(true)
    expect(isSoftwareReviewResult('OK')).toBe(false)
    expect(countSoftwareReviews([null, 'CONDITIONAL', 'APPROVED', null, 'ON_HOLD'])).toEqual({ software: 5, noReview: 2, conditional: 1 })
  })
})

describe('소프트웨어 등록 · 수정 창의 연동 라이선스 칸 — 기본 플랜만 있을 때만(03-decisions 13-351, 리뷰 R-295)', () => {
  const choices = { current: null, options: [] }
  const def = { id: 'p0', isDefault: true }
  it('기능이 꺼졌거나 연결 정보가 없으면(칸 값 null) 그리지 않는다', () => {
    expect(softwareSeatSkuOf(null, [def])).toBeNull()
    expect(softwareSeatSkuOf(null, null)).toBeNull()
  })
  it('기본 플랜 하나뿐이면 그 플랜에, 등록이면 플랜 없이 그린다', () => {
    expect(softwareSeatSkuOf(choices, [def])).toEqual({ choices, planId: 'p0' })
    expect(softwareSeatSkuOf(choices, null)).toEqual({ choices, planId: null })
  })
  it('플랜이 둘 이상이거나 기본 플랜이 없으면 그리지 않는다 — 플랜 수정 칸에서 본다', () => {
    expect(softwareSeatSkuOf(choices, [def, { id: 'p1', isDefault: false }])).toBeNull()
    expect(softwareSeatSkuOf(choices, [{ id: 'p1', isDefault: false }])).toBeNull()
    expect(softwareSeatSkuOf(choices, [])).toBeNull()
  })
})

describe('업무 도구 줄 상태를 한 틀 꼴로(리뷰 R-315 · 리뷰 450)', () => {
  const base = { provider: 'GOOGLE' as const, connection: { hint: '····AB12', savedAt: '2026-12-01T00:00:00Z', savedByName: '가상 관리자', missing: [] }, lastOk: null, failDays: 0 }
  it('연결 정보 없음 · 기록 없음 · 연결됨 · 실패 중', () => {
    expect(seatStatusOf({ ...base, connection: null }).state).toBe('NOT_SET')
    expect(seatStatusOf(base).state).toBe('NO_HISTORY')
    const ok = { at: '2026-12-28T00:00:00Z', assigned: 3, released: 1 }
    expect(seatStatusOf({ ...base, lastOk: ok })).toEqual({ key: 'seat-google', state: 'CONNECTED', lastOkAt: ok.at, failDays: 0 })
    expect(seatStatusOf({ ...base, lastOk: ok, failDays: 3 })).toEqual({ key: 'seat-google', state: 'FAILING', lastOkAt: ok.at, failDays: 3 })
  })
})

describe('seatDeleteLine — 연결 정보 삭제 창 한 줄(13-383 ③ 보충 · 리뷰 R-316)', () => {
  it('Intune 이 화면 값을 쓰지 않으면 지금 문구 그대로', () => {
    expect(seatDeleteLine(null)).toBe('자동 반영이 멈춤')
  })
  it('Intune 이 화면 값을 쓰면 PC 관리 수집도 멈춘다', () => {
    expect(seatDeleteLine({ saved: false })).toBe('자동 반영 · PC 관리 수집이 멈춤')
  })
  it('다른 앱 등록도 저장돼 있으면 함께 삭제됨을 알린다', () => {
    expect(seatDeleteLine({ saved: true })).toBe('자동 반영 · PC 관리 수집이 멈춤 · Intune 다른 앱 등록도 삭제')
  })
})
