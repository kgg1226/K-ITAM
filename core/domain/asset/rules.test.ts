import { describe, expect, it } from 'vitest'
import { TransitionDenied } from '@/core/domain/errors'
import {
  ACTION_FROM, LEAVE_BLOCKING_STATUSES, acceptReturn, assign, assignShared, blocksLeave, canAssign, canExtendLoan, canTransition, completeWipe, dispose,
  extendLoan, loanDueOk, loanExtendCount, repairIn, repairOut, REPAIR_OUT_WIPE_ONLY, canRepairOutToUse,
  canCarryOut, carryExtendCount, carryIn, carryInDateOk, carryOut, carryOutDatesOk, extendCarry,
  type OpAction,
} from './rules'
import type { Asset, Cia, OpStatus } from './types'

const base: Asset = {
  id: 'a1', version: 0, assetNo: 'NB-0001', serial: 'SN1', name: 'Novabook Pro 14',
  classId: null, attrs: {}, opStatus: 'IN_STOCK', incidentStatus: 'NONE', incidentKind: null, auditUnchecked: false, repairAfterReturn: false,
  holderId: null,
  sharedOrgId: null, cia: { c: 1, i: 1, a: 1 }, ciaSource: 'INHERITED', inheritedFrom: null,
  warrantyUntil: null, eolUntil: null,
  model: null, osProduct: null, osRelease: null, osEdition: null, osDetail: null, osDetailAt: null,
  purchasePrice: null, purchasedAt: null, noReplace: false,
  loanApproverId: null, loanReason: null, loanDueAt: null,
  carryOutAt: null, carryOutReason: null, carryOutMemo: null, carryOutApproverId: null, carryInDueAt: null,
}
const high: Cia = { c: 3, i: 2, a: 3 }
const grade = { cia: high, jobRoleId: 'r1' }

describe('자산 상태 전이', () => {
  it('재고 자산만 배정된다', () => {
    expect(canAssign(base)).toBe(true)
    expect(canAssign({ ...base, opStatus: 'IN_USE' })).toBe(false)
    expect(canAssign({ ...base, incidentStatus: 'LOST' })).toBe(false)
  })

  it('배정하면 사용자의 직무 등급을 물려받는다', () => {
    const r = assign(base, 'p1', grade)
    expect(r.opStatus).toBe('IN_USE')
    expect(r.holderId).toBe('p1')
    expect(r.cia).toEqual(high)
    expect(r.ciaSource).toBe('INHERITED')
    expect(r.inheritedFrom).toBe('r1')
  })

  it('직무가 없는 사람에게 배정하면 재고 등급을 유지한다', () => {
    const r = assign(base, 'p1', null)
    expect(r.cia).toEqual({ c: 1, i: 1, a: 1 })
    expect(r.inheritedFrom).toBeNull()
  })

  it('회수 접수 시점에는 등급이 유지된다', () => {
    const r = acceptReturn(assign(base, 'p1', grade))
    expect(r.opStatus).toBe('WIPE_REQUIRED')
    expect(r.cia).toEqual(high)
    expect(r.holderId).toBe('p1')
  })

  it('초기화를 완료한 시점에 등급이 하급으로 돌아간다', () => {
    const r = completeWipe(acceptReturn(assign(base, 'p1', grade)))
    expect(r.opStatus).toBe('IN_STOCK')
    expect(r.cia).toEqual({ c: 1, i: 1, a: 1 })
    expect(r.holderId).toBeNull()
    expect(r.inheritedFrom).toBeNull()
  })

  it('사용 중에서 재고로 바로 갈 수 없다', () => {
    const inUse = assign(base, 'p1', grade)
    expect(canTransition(inUse.opStatus, 'IN_STOCK')).toBe(false)
    expect(() => completeWipe(inUse)).toThrow()
  })

  it('사용 중에서 폐기로 바로 갈 수 없다 — 데이터가 남은 채로 폐기되면 안 된다', () => {
    expect(() => dispose(assign(base, 'p1', grade))).toThrow()
  })

  it('수리 중에도 사용자와 등급은 그대로다', () => {
    const r = repairIn(assign(base, 'p1', grade))
    expect(r.opStatus).toBe('REPAIR')
    expect(r.holderId).toBe('p1')
    expect(r.cia).toEqual(high)
  })

  it('수리에서 재고·폐기로 바로 갈 수 없다 — 초기화를 건너뛰는 샛길', () => {
    const r = repairIn(assign(base, 'p1', grade))
    expect(canTransition(r.opStatus, 'IN_STOCK')).toBe(false)
    expect(canTransition(r.opStatus, 'DISPOSED')).toBe(false)
  })

  it('수리 완료는 사용 중이나 초기화 필요로만 간다', () => {
    const r = repairIn(assign(base, 'p1', grade))
    expect(repairOut(r, 'IN_USE').opStatus).toBe('IN_USE')
    expect(repairOut(r, 'WIPE_REQUIRED').opStatus).toBe('WIPE_REQUIRED')
  })

  it('사용자가 없으면 수리 완료로 사용 중에 돌릴 수 없다', () => {
    const r = repairIn({ ...base, opStatus: 'IN_STOCK' })
    expect(() => repairOut(r, 'IN_USE')).toThrow()
  })

  it('재고와 초기화 필요에서는 폐기할 수 있다', () => {
    expect(dispose(base).opStatus).toBe('DISPOSED')
    expect(dispose(acceptReturn(assign(base, 'p1', grade))).opStatus).toBe('DISPOSED')
  })

  it('폐기하면 반출 기록과 실사 미확인 표시를 비우고 사고 상태는 그대로 둔다(13-428 · 리뷰 R-385)', () => {
    const out = {
      ...base, auditUnchecked: true, incidentStatus: 'INVESTIGATING' as const, incidentKind: 'LOSS' as const,
      carryOutAt: '2027-01-01', carryOutReason: 'REPAIR' as const, carryOutMemo: 'm', carryOutApproverId: 'p9', carryInDueAt: '2027-01-05',
    }
    const d = dispose(out)
    expect(d).toMatchObject({
      opStatus: 'DISPOSED', auditUnchecked: false, incidentStatus: 'INVESTIGATING', incidentKind: 'LOSS',
      carryOutAt: null, carryOutReason: null, carryOutMemo: null, carryOutApproverId: null, carryInDueAt: null,
    })
  })

  it('폐기에서 나가는 길은 없다', () => {
    const d = dispose(base)
    expect(canTransition(d.opStatus, 'IN_STOCK')).toBe(false)
    expect(canTransition(d.opStatus, 'IN_USE')).toBe(false)
  })
})

/** 막힌 전이가 던진 것 — 코드는 필드에만, 문장(message)에는 영문 대문자 코드가 없다(리뷰 50) */
function denied(fn: () => unknown): TransitionDenied {
  try { fn() } catch (e) {
    expect(e).toBeInstanceOf(TransitionDenied)
    expect((e as Error).message).not.toMatch(/[A-Z_]{3,}/)
    return e as TransitionDenied
  }
  throw new Error('막히지 않았다')
}

describe('동작마다 시작할 수 있는 상태(ACTION_FROM) — 전이표의 칸 이름', () => {
  const repairing = repairIn(assign(base, 'p1', grade))

  it('수리 중인 자산은 할당하지 않는다 — 초기화 없이 다른 사람에게 넘어가는 샛길(일괄 지정으로 화면에서 닿는다)', () => {
    // 전이표에는 REPAIR → IN_USE 가 있다. 그 칸은 "수리 완료 · 반납" 이지 할당이 아니다
    expect(canTransition('REPAIR', 'IN_USE')).toBe(true)
    const e = denied(() => assign(repairing, 'p2', grade))
    expect(e).toMatchObject({ subject: 'asset', action: 'ASSIGN', from: 'REPAIR', allowed: ['IN_STOCK'], incident: null })
    expect(canAssign(repairing)).toBe(false)
  })

  it('회수 접수는 사용 중에서만 — 수리 중에서 회수로 가는 길은 "수리 완료"(REPAIR_OUT)다', () => {
    expect(denied(() => acceptReturn(repairing))).toMatchObject({ action: 'RETURN', from: 'REPAIR', allowed: ['IN_USE'] })
  })

  it('수리 완료는 수리 중에서만 — 사용 중 자산에 적으면 회수 접수 이력이 "수리 완료" 로 남는다', () => {
    expect(denied(() => repairOut(assign(base, 'p1', grade), 'WIPE_REQUIRED')))
      .toMatchObject({ action: 'REPAIR_OUT', from: 'IN_USE', allowed: ['REPAIR'] })
  })

  it('표가 막는 전이도 같은 오류 — 무엇을 하려 했는지 · 지금 상태 · 할 수 있는 상태를 싣는다', () => {
    expect(denied(() => assign(assign(base, 'p1', grade), 'p2', grade)))
      .toMatchObject({ action: 'ASSIGN', from: 'IN_USE', allowed: ['IN_STOCK'] })
    expect(denied(() => dispose(assign(base, 'p1', grade))))
      .toMatchObject({ action: 'DISPOSE', from: 'IN_USE', allowed: ['IN_STOCK', 'WIPE_REQUIRED'] })
  })

  it('분실 처리 중인 자산의 할당 — 운영 상태는 맞아도 사고 상태를 싣고 막는다', () => {
    expect(denied(() => assign({ ...base, incidentStatus: 'SUSPECT_LOST' }, 'p1', grade)))
      .toMatchObject({ action: 'ASSIGN', from: 'IN_STOCK', incident: 'SUSPECT_LOST' })
  })

  it('표의 모든 칸이 전이표(ALLOWED)가 허락하는 길이다 — 동작이 갈 곳으로 실제로 갈 수 있다', () => {
    const goes: Record<OpAction, OpStatus[]> = {
      ASSIGN: ['IN_USE'], RETURN: ['WIPE_REQUIRED'], WIPE_DONE: ['IN_STOCK'],
      REPAIR_IN: ['REPAIR'], REPAIR_OUT: ['IN_USE', 'WIPE_REQUIRED'], DISPOSE: ['DISPOSED'],
    }
    for (const [action, froms] of Object.entries(ACTION_FROM) as [OpAction, readonly OpStatus[]][]) {
      for (const from of froms) {
        expect(goes[action].some((to) => canTransition(from, to)), `${action} ← ${from}`).toBe(true)
      }
    }
  })
})

describe('퇴사를 막는 상태(03-decisions 13-155 · 리뷰 R-68)', () => {
  it('사용 중 · 수리 중만 막는다 — 회수 접수한 자산(초기화 필요) · 재고 · 폐기는 막지 않는다', () => {
    expect([...LEAVE_BLOCKING_STATUSES]).toEqual(['IN_USE', 'REPAIR'])
    const b = (opStatus: Asset['opStatus'], repairAfterReturn = false) => blocksLeave({ opStatus, repairAfterReturn })
    expect(b('IN_USE')).toBe(true)
    expect(b('REPAIR')).toBe(true)
    expect(b('WIPE_REQUIRED')).toBe(false)
    expect(b('IN_STOCK')).toBe(false)
    expect(b('DISPOSED')).toBe(false)
  })

  it('회수 접수한 뒤 수리 입고한 기기는 막지 않는다(13-435 · 리뷰 R-394)', () => {
    expect(blocksLeave({ opStatus: 'REPAIR', repairAfterReturn: true })).toBe(false)
  })
})

describe('회수한 기기의 수리(03-flows lifecycle "회수한 기기의 수리", 13-435 · 리뷰 R-394)', () => {
  it('초기화 필요에서 입고하면 회수한 상태를 표시하고, 사용 중 · 재고에서 입고하면 표시하지 않는다', () => {
    const returned = repairIn(acceptReturn(assign(base, 'p1', grade)))
    expect(returned.repairAfterReturn).toBe(true)
    expect(repairIn(assign(base, 'p1', grade)).repairAfterReturn).toBe(false)
    expect(repairIn(base).repairAfterReturn).toBe(false)
  })

  it('회수한 기기는 사용자가 있어도 사용 중으로 가지 않고, 초기화 필요로는 간다 — 표시는 꺼진다', () => {
    const returned = repairIn(acceptReturn(assign(base, 'p1', grade)))
    expect(canRepairOutToUse(returned)).toBe(false)
    expect(() => repairOut(returned, 'IN_USE')).toThrow(REPAIR_OUT_WIPE_ONLY)
    expect(repairOut(returned, 'WIPE_REQUIRED')).toMatchObject({ opStatus: 'WIPE_REQUIRED', repairAfterReturn: false, holderId: 'p1' })
  })

  it('사용자 · 사용 조직이 없는 자산도 같은 문장으로 거절한다', () => {
    expect(() => repairOut(repairIn(base), 'IN_USE')).toThrow(REPAIR_OUT_WIPE_ONLY)
  })

  it('수리 완료 · 회수는 대여 정보를 비우고, 수리 완료 · 반납은 그대로 둔다', () => {
    const loan = { approverId: 'p2', reason: '출장 자료', dueAt: '2027-02-01' }
    const lent = repairIn(assign(base, 'p1', grade, loan))
    expect(repairOut(lent, 'WIPE_REQUIRED')).toMatchObject({ loanApproverId: null, loanReason: null, loanDueAt: null })
    expect(repairOut(lent, 'IN_USE')).toMatchObject({ loanApproverId: 'p2', loanDueAt: '2027-02-01' })
  })
})

// 보조저장매체 대여(03-flows 28, 03-decisions 13-255, 리뷰 R-193)
describe('보조저장매체 대여 · 연장', () => {
  const loan = { approverId: 'p9', reason: '외부 교육 자료 옮김', dueAt: '2026-12-31' }

  it('배정하면 대여 세 칸을 채우고, 대여가 아니면 비운다', () => {
    const r = assign(base, 'p1', grade, loan)
    expect([r.loanApproverId, r.loanReason, r.loanDueAt]).toEqual(['p9', '외부 교육 자료 옮김', '2026-12-31'])
    const plain = assign({ ...base, loanApproverId: 'old', loanReason: 'x', loanDueAt: '2020-01-01' }, 'p1', grade)
    expect([plain.loanApproverId, plain.loanReason, plain.loanDueAt]).toEqual([null, null, null])
  })

  it('회수하면 대여가 끝난다 — 세 칸을 비운다', () => {
    const r = acceptReturn(assign(base, 'p1', grade, loan))
    expect([r.opStatus, r.loanApproverId, r.loanReason, r.loanDueAt]).toEqual(['WIPE_REQUIRED', null, null, null])
  })

  it('새 반납 예정일 — 오늘보다 뒤, 연장이면 지금 예정일보다도 뒤', () => {
    expect(loanDueOk('2026-12-18', '2026-12-17')).toBe(true)
    expect(loanDueOk('2026-12-17', '2026-12-17')).toBe(false)
    expect(loanDueOk('2027-01-01', '2026-12-17', '2026-12-31')).toBe(true)
    expect(loanDueOk('2026-12-31', '2026-12-17', '2026-12-31')).toBe(false)
    expect(loanDueOk('2026-12-20', '2026-12-17', '2026-12-31')).toBe(false)
    // 예정일이 이미 지났으면 오늘이 기준이다
    expect(loanDueOk('2026-12-17', '2026-12-17', '2026-12-10')).toBe(false)
    expect(loanDueOk('2026-12-18', '2026-12-17', '2026-12-10')).toBe(true)
  })

  it('연장은 사용 중인 대여 자산만 — 반납 예정일만 바꾸고 승인자 · 사유는 그대로', () => {
    const lent = assign(base, 'p1', grade, loan)
    expect(canExtendLoan(lent)).toBe(true)
    const r = extendLoan(lent, '2027-03-31')
    expect([r.loanDueAt, r.loanApproverId, r.loanReason]).toEqual(['2027-03-31', 'p9', '외부 교육 자료 옮김'])
    expect(canExtendLoan(assign(base, 'p1', grade))).toBe(false)
    expect(() => extendLoan(acceptReturn(lent), '2027-03-31')).toThrow(TransitionDenied)
  })

  it('연장 횟수 — 지금 배정 뒤의 LOAN_EXTEND 만 센다', () => {
    expect(loanExtendCount([])).toBe(0)
    expect(loanExtendCount(['ASSIGN', 'LOAN_EXTEND', 'LOAN_EXTEND'])).toBe(2)
    expect(loanExtendCount(['ASSIGN', 'LOAN_EXTEND', 'RETURN', 'ASSIGN'])).toBe(0)
    expect(loanExtendCount(['ASSIGN', 'LOAN_EXTEND', 'RETURN', 'ASSIGN', 'LOAN_EXTEND'])).toBe(1)
  })
})

describe('기기 반출입(03-flows 29, 리뷰 R-194)', () => {
  const c = { outAt: '2026-12-17', reason: 'REPAIR' as const, memo: null, approverId: 'p9', dueAt: '2026-12-31' }

  it('반출은 운영 상태를 바꾸지 않고 칸 다섯을 채운다 — 반입은 모두 비운다', () => {
    const r = carryOut({ ...base, opStatus: 'IN_USE' }, c)
    expect(r.opStatus).toBe('IN_USE')
    expect([r.carryOutAt, r.carryOutReason, r.carryOutApproverId, r.carryInDueAt]).toEqual(['2026-12-17', 'REPAIR', 'p9', '2026-12-31'])
    const back = carryIn(r)
    expect([back.carryOutAt, back.carryOutReason, back.carryOutMemo, back.carryOutApproverId, back.carryInDueAt]).toEqual([null, null, null, null, null])
  })

  it('분실 · 폐기 자산, 이미 반출 중인 자산은 반출 기록을 받지 않는다 — 반출 중이 아니면 반입 · 연장도 없다', () => {
    expect(canCarryOut({ ...base, opStatus: 'REPAIR' })).toBe(true)
    expect(() => carryOut({ ...base, opStatus: 'DISPOSED' }, c)).toThrow(TransitionDenied)
    expect(() => carryOut({ ...base, incidentStatus: 'LOST' }, c)).toThrow(TransitionDenied)
    expect(() => carryOut(carryOut(base, c), c)).toThrow(TransitionDenied)
    expect(() => carryIn(base)).toThrow(TransitionDenied)
    expect(() => extendCarry(base, '2027-01-31')).toThrow(TransitionDenied)
    expect(extendCarry(carryOut(base, c), '2027-01-31').carryInDueAt).toBe('2027-01-31')
  })

  it('날짜 — 반출일은 오늘 또는 앞, 반입 예정일은 반출일 뒤, 반입일은 반출일 뒤 · 오늘 또는 앞', () => {
    expect(carryOutDatesOk('2026-12-17', '2026-12-18', '2026-12-17')).toBe(true)
    expect(carryOutDatesOk('2026-12-18', '2026-12-20', '2026-12-17')).toBe(false)
    expect(carryOutDatesOk('2026-12-10', '2026-12-10', '2026-12-17')).toBe(true) // 같은 날 반입 예정(13-261)
    expect(carryOutDatesOk('2026-12-10', '2026-12-09', '2026-12-17')).toBe(false)
    expect(carryInDateOk('2026-12-17', '2026-12-10', '2026-12-17')).toBe(true)
    expect(carryInDateOk('2026-12-10', '2026-12-10', '2026-12-17')).toBe(true) // 같은 날 반입(13-261)
    expect(carryInDateOk('2026-12-09', '2026-12-10', '2026-12-17')).toBe(false)
    expect(carryInDateOk('2026-12-18', '2026-12-10', '2026-12-17')).toBe(false)
  })

  it('연장 횟수 — 지금 반출 뒤의 CARRY_EXTEND 만 센다', () => {
    expect(carryExtendCount(['CARRY_OUT', 'CARRY_EXTEND', 'CARRY_EXTEND'])).toBe(2)
    expect(carryExtendCount(['CARRY_OUT', 'CARRY_EXTEND', 'CARRY_IN', 'CARRY_OUT'])).toBe(0)
    expect(carryExtendCount(['CARRY_OUT', 'CARRY_EXTEND', 'LOAN_EXTEND'])).toBe(1)
  })
})

describe('공용 배정(03-flows 6 "공용 배정" · 13-321 · 리뷰 R-273)', () => {
  const ORG = '00000000-0000-4000-8000-0000000000aa'
  it('재고를 공용으로 — 사람 없이 사용 조직만, 등급은 그대로', () => {
    const a = assignShared(base, ORG)
    expect(a).toMatchObject({ opStatus: 'IN_USE', holderId: null, sharedOrgId: ORG, cia: base.cia })
  })
  it('사람에게 배정하면 사용 조직이 비고, 회수 뒤에도 남았다가 초기화 완료 · 폐기에서 빈다', () => {
    const shared = assignShared(base, ORG)
    const returned = acceptReturn(shared)
    expect(returned.sharedOrgId).toBe(ORG)
    expect(completeWipe(returned).sharedOrgId).toBeNull()
    expect(assign(base, 'p1', { cia: base.cia, jobRoleId: 'j1' }).sharedOrgId).toBeNull()
  })
  it('공용 자산은 수리 출고로 사용 중에 돌아갈 수 있다', () => {
    const inRepair = repairIn(assignShared(base, ORG))
    expect(repairOut(inRepair, 'IN_USE')).toMatchObject({ opStatus: 'IN_USE', sharedOrgId: ORG })
  })
  it('사용 중이면 공용 배정을 거절한다', () => {
    expect(() => assignShared(assignShared(base, ORG), ORG)).toThrow(TransitionDenied)
  })
})
