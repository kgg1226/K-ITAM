import { describe, expect, it } from 'vitest'
import { TransitionDenied } from '@/core/domain/errors'
import {
  ACTION_FROM, LEAVE_BLOCKING_STATUSES, acceptReturn, assign, assignShared, blocksLeave, canAssign, canExtendLoan, canTransition, completeWipe, dispose,
  extendLoan, loanDueOk, loanExtendCount, repairIn, repairOut, REPAIR_OUT_WIPE_ONLY, canRepairOutToUse,
  canCarryOut, carryExtendCount, carryIn, carryInDateOk, carryOut, carryOutDatesOk, extendCarry,
  canCarryIn, canStartAction, isLostConfirmed,
  type OpAction,
} from './rules'
import { applyIncident } from './incident'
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
    const b = (opStatus: Asset['opStatus'], repairAfterReturn = false) => blocksLeave({ opStatus, repairAfterReturn, incidentStatus: 'NONE' })
    expect(b('IN_USE')).toBe(true)
    expect(b('REPAIR')).toBe(true)
    expect(b('WIPE_REQUIRED')).toBe(false)
    expect(b('IN_STOCK')).toBe(false)
    expect(b('DISPOSED')).toBe(false)
  })

  it('회수 접수한 뒤 수리 입고한 기기는 막지 않는다(13-435 · 리뷰 R-394)', () => {
    expect(blocksLeave({ opStatus: 'REPAIR', repairAfterReturn: true, incidentStatus: 'NONE' })).toBe(false)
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

// 분실로 확정한 자산(03-flows loss "분실로 확정한 자산", 03-decisions 13-461 · 리뷰 R-428)
describe('분실로 확정한 자산', () => {
  const INCIDENTS = ['NONE', 'SUSPECT_LOST', 'INVESTIGATING', 'LOST'] as const
  const OPS: OpStatus[] = ['IN_STOCK', 'IN_USE', 'WIPE_REQUIRED', 'REPAIR', 'DISPOSED']
  const ACTIONS: OpAction[] = ['ASSIGN', 'RETURN', 'WIPE_DONE', 'REPAIR_IN', 'REPAIR_OUT', 'DISPOSE']

  it('사고 상태 네 가지 × 운영 상태 다섯 가지 — 분실 확정은 폐기만, 나머지는 운영 상태 표대로(할당은 사고가 없을 때만)', () => {
    for (const incidentStatus of INCIDENTS) {
      for (const opStatus of OPS) {
        for (const action of ACTIONS) {
          const want = incidentStatus === 'LOST'
            ? action === 'DISPOSE' && opStatus !== 'DISPOSED'
            : ACTION_FROM[action].includes(opStatus) && (action !== 'ASSIGN' || incidentStatus === 'NONE')
          expect(canStartAction({ opStatus, incidentStatus }, action), `${incidentStatus} ${opStatus} ${action}`).toBe(want)
        }
      }
    }
  })

  it('분실 확정만 해당한다 — 확정 전(분실 의심 · 조사 중)과 사고 없음은 아니다', () => {
    expect(INCIDENTS.filter((incidentStatus) => isLostConfirmed({ incidentStatus }))).toEqual(['LOST'])
  })

  it('분실 외 종류의 확정은 사고 상태가 없음으로 가므로 제외하지 않는다', () => {
    const malware = applyIncident(applyIncident({ ...base, opStatus: 'IN_USE', holderId: 'p1' }, 'REPORT', 'MALWARE'), 'CONFIRM')
    expect(malware.incidentStatus).toBe('NONE')
    expect(isLostConfirmed(malware)).toBe(false)
    expect(blocksLeave(malware)).toBe(true)
  })

  const lost = (over: Partial<Asset> = {}): Asset => ({ ...base, opStatus: 'IN_USE', holderId: 'p1', incidentStatus: 'LOST', incidentKind: 'LOSS', ...over })

  it('퇴사를 막지 않는다 — 사용 중 · 수리 중이어도', () => {
    expect(blocksLeave(lost())).toBe(false)
    expect(blocksLeave(lost({ opStatus: 'REPAIR' }))).toBe(false)
    expect(blocksLeave({ ...lost(), incidentStatus: 'SUSPECT_LOST' })).toBe(true)
  })

  it('기기가 있어야 하는 동작은 사고 상태와 함께 거절한다', () => {
    const denied = (fn: () => unknown) => {
      try { fn() } catch (e) {
        expect(e).toBeInstanceOf(TransitionDenied)
        expect((e as TransitionDenied).incident).toBe('LOST')
        return
      }
      throw new Error('거절하지 않음')
    }
    denied(() => acceptReturn(lost()))
    denied(() => completeWipe(lost({ opStatus: 'WIPE_REQUIRED' })))
    denied(() => repairIn(lost()))
    denied(() => repairOut(lost({ opStatus: 'REPAIR' }), 'WIPE_REQUIRED'))
    const carried = lost({ carryOutAt: '2026-12-21', carryInDueAt: '2026-12-30', carryOutReason: 'TRIP' })
    denied(() => carryIn(carried))
    denied(() => extendCarry(carried, '2027-02-01'))
    denied(() => extendLoan(lost({ loanDueAt: '2027-01-10', loanApproverId: 'p2', loanReason: '출장' }), '2027-02-01'))
    expect(canCarryIn(carried)).toBe(false)
    expect(canCarryIn({ ...carried, incidentStatus: 'NONE' })).toBe(true)
    expect(canExtendLoan(lost({ loanDueAt: '2027-01-10' }))).toBe(false)
  })

  it('폐기는 운영 상태와 관계없이 받는다 — 사용 중 · 수리 중도 회수 없이. 반출 기록은 함께 비운다', () => {
    for (const opStatus of ['IN_USE', 'REPAIR', 'IN_STOCK', 'WIPE_REQUIRED'] as const) {
      const out = dispose(lost({ opStatus, carryOutAt: '2026-12-21', carryInDueAt: '2026-12-30' }))
      expect(out.opStatus).toBe('DISPOSED')
      expect(out.holderId).toBeNull()
      expect(out.carryInDueAt).toBeNull()
      expect(out.incidentStatus).toBe('LOST')
    }
    expect(() => dispose(lost({ opStatus: 'DISPOSED' }))).toThrow(TransitionDenied)
    // 분실이 아니면 지금 그대로 — 사용 중에서 바로 폐기하지 않는다
    expect(() => dispose({ ...lost(), incidentStatus: 'INVESTIGATING' })).toThrow(TransitionDenied)
  })

  it('되찾음 — 사용자가 퇴사했으면 사용 중 · 수리 중을 초기화 필요로, 대여 정보를 비운다. 재직 중이면 그대로', () => {
    const loan = { loanDueAt: '2027-01-10', loanApproverId: 'p2', loanReason: '출장' }
    const left = applyIncident(lost(loan), 'DISMISS', 'LOSS', true)
    expect(left).toMatchObject({ incidentStatus: 'NONE', opStatus: 'WIPE_REQUIRED', loanDueAt: null, loanApproverId: null, loanReason: null, holderId: 'p1' })
    const repairLeft = applyIncident(lost({ opStatus: 'REPAIR', repairAfterReturn: false }), 'DISMISS', 'LOSS', true)
    expect(repairLeft).toMatchObject({ opStatus: 'WIPE_REQUIRED', repairAfterReturn: false })
    const stay = applyIncident(lost(loan), 'DISMISS', 'LOSS', false)
    expect(stay).toMatchObject({ incidentStatus: 'NONE', opStatus: 'IN_USE', loanDueAt: '2027-01-10' })
    // 재고 · 초기화 필요는 그대로, 확정 전 종결도 운영 상태를 바꾸지 않는다
    expect(applyIncident(lost({ opStatus: 'IN_STOCK', holderId: null }), 'DISMISS', 'LOSS', true).opStatus).toBe('IN_STOCK')
    expect(applyIncident({ ...lost(), incidentStatus: 'SUSPECT_LOST' }, 'DISMISS', 'LOSS', true).opStatus).toBe('IN_USE')
  })
})
