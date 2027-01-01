// 상태 전이 규칙. 순수 함수이며 DB 를 모른다.
// 전이표는 docs/design/03-flows.md 의 "운영 상태 전이표" 가 정본이다.
import { Conflict, TransitionDenied } from '@/core/domain/errors'
import type { Asset, AssetCarry, AssetLoan, CarryOutReason, Cia, OpStatus } from './types'

/** 재고 등급. 사용자가 없는 자산은 이 등급이다 — 등록 직후와 초기화 완료 뒤. */
export const STOCK_CIA: Cia = { c: 1, i: 1, a: 1 }

/** 표에 없는 전이는 거부한다. */
const ALLOWED: Record<OpStatus, OpStatus[]> = {
  IN_STOCK: ['IN_USE', 'REPAIR', 'DISPOSED'],
  IN_USE: ['WIPE_REQUIRED', 'REPAIR'],
  WIPE_REQUIRED: ['IN_STOCK', 'REPAIR', 'DISPOSED'],
  REPAIR: ['IN_USE', 'WIPE_REQUIRED'],
  DISPOSED: [],
}

/**
 * 사용자의 퇴사를 막는 운영 상태 — 사용 중 · 수리 중(03-decisions 13-155). 회수 접수한 자산(초기화 필요)은 받은 기기라 세지 않는다.
 * 퇴사 처리(directory)의 막는 셈과 퇴사 정리 상자의 "회수할 자산"(lifecycle, 리뷰 R-68)이 이 목록 하나를 쓴다 — 두 곳에 적으면
 * 상자가 비었는데 퇴사가 막히거나 그 반대가 된다.
 */
export const LEAVE_BLOCKING_STATUSES = ['IN_USE', 'REPAIR'] as const satisfies readonly OpStatus[]

export function blocksLeave(status: OpStatus): boolean {
  return (LEAVE_BLOCKING_STATUSES as readonly OpStatus[]).includes(status)
}

export function canTransition(from: OpStatus, to: OpStatus): boolean {
  return ALLOWED[from].includes(to)
}

/** 자산 상세의 동작 단추 · 자산 목록의 일괄 처리 · CSV 가져오기가 부르는 동작. 이벤트 이름과 같다(03-flows 6). */
export type OpAction = 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE'

/**
 * 동작마다 시작할 수 있는 상태 — 03-flows "운영 상태 전이표" 의 칸 이름을 동작 쪽에서 읽은 것.
 *
 * 전이표(ALLOWED)는 상태끼리의 길만 본다. 그것만 보면 `REPAIR → IN_USE`(표의 칸은 "수리 완료 · 반납")가 있으니
 * 수리 중인 자산에 **할당**이 통과해, 초기화 없이 다른 사람에게 넘어간다 — 표가 막으려던 샛길이다.
 * 자산 목록의 일괄 지정(U-12c)은 고른 줄 모두에 할당을 보내므로 화면에서도 닿는다. 그래서 동작의 출발 상태도 본다.
 * 자산 상세의 단추(modules/lifecycle `actionsFor`)와 전이 오류 문구(core/locales `transitionText`)도 이 표에서 나온다.
 */
export const ACTION_FROM: Record<OpAction, readonly OpStatus[]> = {
  ASSIGN: ['IN_STOCK'],
  RETURN: ['IN_USE'],
  WIPE_DONE: ['WIPE_REQUIRED'],
  REPAIR_IN: ['IN_STOCK', 'IN_USE', 'WIPE_REQUIRED'],
  REPAIR_OUT: ['REPAIR'],
  DISPOSE: ['IN_STOCK', 'WIPE_REQUIRED'],
}

/** 막으면 코드만 던진다 — 문장은 화면에 가까운 층이 만든다(리뷰 50, core/domain/errors `TransitionDenied`). */
function assertAction(asset: Asset, action: OpAction, to: OpStatus) {
  if (!ACTION_FROM[action].includes(asset.opStatus) || !canTransition(asset.opStatus, to)) {
    throw new TransitionDenied('asset', action, asset.opStatus, ACTION_FROM[action])
  }
}

export function canAssign(asset: Asset): boolean {
  return ACTION_FROM.ASSIGN.includes(asset.opStatus) && asset.incidentStatus === 'NONE'
}

/** 배정. 사용자의 직무 등급을 자산에 복사하고 출처를 남긴다. */
export function assign(
  asset: Asset,
  holderId: string,
  grade: { cia: Cia; jobRoleId: string } | null,
  loan: AssetLoan | null = null,
): Asset {
  assertAction(asset, 'ASSIGN', 'IN_USE')
  if (asset.incidentStatus !== 'NONE') {
    throw new TransitionDenied('asset', 'ASSIGN', asset.opStatus, ACTION_FROM.ASSIGN, asset.incidentStatus, asset.incidentKind ?? null)
  }
  return {
    ...asset,
    holderId,
    sharedOrgId: null,
    opStatus: 'IN_USE',
    // 직무가 없으면 물려받을 등급이 없다. 재고 등급을 그대로 둔다.
    cia: grade ? grade.cia : asset.cia,
    ciaSource: grade ? 'INHERITED' : asset.ciaSource,
    inheritedFrom: grade ? grade.jobRoleId : null,
    // 대여(보조저장매체, 03-flows 28) — 그 분류가 아니면 비운다
    loanApproverId: loan ? loan.approverId : null,
    loanReason: loan ? loan.reason : null,
    loanDueAt: loan ? loan.dueAt : null,
  }
}

/**
 * 공용 배정(03-flows 6 "공용 배정", 03-decisions 13-321 · 리뷰 R-273) — 사람 대신 사용 조직. 물려받을 직무가 없어 등급은 그대로 둔다
 * (직무 없는 사람에게 배정할 때와 같다). 대여는 사람에게만이라 비운다 — 보조저장매체 분류인지는 부르는 쪽이 먼저 막는다.
 */
export function assignShared(asset: Asset, orgId: string): Asset {
  assertAction(asset, 'ASSIGN', 'IN_USE')
  if (asset.incidentStatus !== 'NONE') {
    throw new TransitionDenied('asset', 'ASSIGN', asset.opStatus, ACTION_FROM.ASSIGN, asset.incidentStatus, asset.incidentKind ?? null)
  }
  return {
    ...asset,
    holderId: null,
    sharedOrgId: orgId,
    opStatus: 'IN_USE',
    inheritedFrom: null,
    loanApproverId: null,
    loanReason: null,
    loanDueAt: null,
  }
}

export function acceptReturn(asset: Asset): Asset {
  assertAction(asset, 'RETURN', 'WIPE_REQUIRED')
  // 등급을 낮추지 않는다. 초기화 전까지 기기에 데이터가 남아 있다. 대여는 회수로 끝난다(03-flows 28).
  return { ...asset, opStatus: 'WIPE_REQUIRED', loanApproverId: null, loanReason: null, loanDueAt: null }
}

/** 대여 사유 · 연장 사유의 길이(03-flows 28) */
export const LOAN_REASON_MAX = 200

/**
 * 새 반납 예정일이 맞는지(03-flows 28). 배정 때는 오늘보다 뒤, 연장 때는 지금 예정일과 오늘보다 모두 뒤여야 한다.
 * 날짜는 YYYY-MM-DD 라 글자 비교가 날짜 비교다.
 */
export function loanDueOk(due: string, today: string, current: string | null = null): boolean {
  return due > today && (current === null || due > current)
}

/** 연장할 수 있는지 — 사용 중이고 대여 중인 자산만(03-flows 28) */
export function canExtendLoan(asset: Pick<Asset, 'opStatus' | 'loanDueAt'>): boolean {
  return asset.opStatus === 'IN_USE' && asset.loanDueAt !== null
}

/**
 * 대여 연장 — 반납 예정일만 바꾼다(승인자 · 사유는 그대로). 상태가 맞지 않으면 TransitionDenied.
 * 날짜 검사(`loanDueOk`)는 부르는 쪽이 먼저 한다 — 화면 문구가 칸 아래에 붙는다.
 */
export function extendLoan(asset: Asset, dueAt: string): Asset {
  if (!canExtendLoan(asset)) throw new TransitionDenied('asset', 'LOAN_EXTEND', asset.opStatus, ['IN_USE'])
  return { ...asset, loanDueAt: dueAt }
}

/** 연장 횟수 — 지금 배정 뒤의 LOAN_EXTEND 수(02-data-model `asset.loan*`). 이벤트는 오래된 것부터 온다. */
export function loanExtendCount(types: readonly string[]): number {
  let n = 0
  for (const t of types) {
    if (t === 'ASSIGN') n = 0
    else if (t === 'LOAN_EXTEND') n++
  }
  return n
}

/** 반출 사유(03-flows 29) — 고르기 칸의 순서 */
export const CARRY_REASONS: readonly CarryOutReason[] = ['REPAIR', 'INSTALL', 'TRIP', 'OTHER']

/** 반출 중인가 — 반입 예정일이 있으면 반출 중이다(02-data-model `asset.carryOut*`) */
export function isCarriedOut(asset: Pick<Asset, 'carryInDueAt'>): boolean {
  return asset.carryInDueAt !== null
}

/** 반출 기록을 받을 수 있는지 — 반출 중이 아니고, 분실 · 폐기 자산이 아닌 것(03-flows 29 "운영 상태") */
export function canCarryOut(asset: Pick<Asset, 'opStatus' | 'incidentStatus' | 'carryInDueAt'>): boolean {
  return !isCarriedOut(asset) && asset.opStatus !== 'DISPOSED' && asset.incidentStatus !== 'LOST'
}

/**
 * 반출일 · 반입 예정일이 맞는지(03-flows 29) — 반출일은 오늘 또는 앞, 반입 예정일은 반출일과 같거나 뒤(같은 날 반입 허용, 13-261).
 * 날짜는 YYYY-MM-DD 라 글자 비교가 날짜 비교다. 반입일도 같은 꼴이다 — 반출일과 같거나 뒤, 오늘 또는 앞(`carryInDateOk`).
 */
export function carryOutDatesOk(outAt: string, dueAt: string, today: string): boolean {
  return outAt <= today && dueAt >= outAt
}

export function carryInDateOk(inAt: string, outAt: string, today: string): boolean {
  return inAt >= outAt && inAt <= today
}

/**
 * 반출 기록 — 운영 상태는 바꾸지 않는다(03-flows 29). 분실 · 폐기 자산이나 이미 반출 중이면 TransitionDenied.
 * 날짜 · 칸 검사는 부르는 쪽이 먼저 한다 — 화면 문구가 칸 아래에 붙는다.
 */
export function carryOut(asset: Asset, c: AssetCarry): Asset {
  if (!canCarryOut(asset)) {
    throw new TransitionDenied('asset', 'CARRY_OUT', asset.opStatus, ['IN_USE', 'WIPE_REQUIRED', 'IN_STOCK', 'REPAIR'],
      asset.incidentStatus === 'LOST' ? asset.incidentStatus : null)
  }
  return {
    ...asset,
    carryOutAt: c.outAt, carryOutReason: c.reason, carryOutMemo: c.memo, carryOutApproverId: c.approverId, carryInDueAt: c.dueAt,
  }
}

/** 반입 기록 — 반출 칸을 모두 비운다(03-flows 29). 반출 중이 아니면 TransitionDenied */
export function carryIn(asset: Asset): Asset {
  if (!isCarriedOut(asset)) throw new TransitionDenied('asset', 'CARRY_IN', asset.opStatus, [])
  return { ...asset, carryOutAt: null, carryOutReason: null, carryOutMemo: null, carryOutApproverId: null, carryInDueAt: null }
}

/** 반입 연장 — 반입 예정일만 바꾼다(승인자 · 사유 그대로, 03-flows 29). 날짜 검사는 대여 연장과 같은 `loanDueOk` 를 부르는 쪽이 한다 */
export function extendCarry(asset: Asset, dueAt: string): Asset {
  if (!isCarriedOut(asset)) throw new TransitionDenied('asset', 'CARRY_EXTEND', asset.opStatus, [])
  return { ...asset, carryInDueAt: dueAt }
}

/** 반입 연장 횟수 — 지금 반출 뒤의 CARRY_EXTEND 수. 이벤트는 오래된 것부터 온다 */
export function carryExtendCount(types: readonly string[]): number {
  let n = 0
  for (const t of types) {
    if (t === 'CARRY_OUT') n = 0
    else if (t === 'CARRY_EXTEND') n++
  }
  return n
}

export function completeWipe(asset: Asset): Asset {
  assertAction(asset, 'WIPE_DONE', 'IN_STOCK')
  // 이 시점에 비로소 등급이 떨어진다.
  return {
    ...asset,
    opStatus: 'IN_STOCK',
    holderId: null,
    sharedOrgId: null,
    cia: STOCK_CIA,
    ciaSource: 'INHERITED',
    inheritedFrom: null,
  }
}

/** 수리 입고. 사용자와 등급은 그대로 둔다 — 수리 중에도 그 사람의 자산이고 데이터도 남아 있다. */
export function repairIn(asset: Asset): Asset {
  assertAction(asset, 'REPAIR_IN', 'REPAIR')
  return { ...asset, opStatus: 'REPAIR' }
}

/**
 * 수리 완료. 원래 사용자에게 돌려주거나 회수 절차를 탄다.
 * 재고·폐기로 바로 갈 수 없다 — 초기화를 건너뛰는 샛길이 생긴다.
 */
export function repairOut(asset: Asset, to: 'IN_USE' | 'WIPE_REQUIRED'): Asset {
  assertAction(asset, 'REPAIR_OUT', to)
  // 공용 자산은 사용 조직이 사용자 몫이다(13-321)
  if (to === 'IN_USE' && !asset.holderId && !asset.sharedOrgId) {
    throw new Conflict('사용자가 없어 사용 중으로 돌릴 수 없습니다. 회수 절차를 타십시오.')
  }
  return { ...asset, opStatus: to }
}

/**
 * 폐기. 데이터가 남은 채로 폐기되지 않도록 사용 중에서 바로 올 수 없다.
 * 반출 기록과 실사 미확인 표시를 함께 종료한다(03-flows lifecycle "함께 종료하는 기록", 03-decisions 13-428 · 리뷰 R-385) —
 * 반출 중에도 폐기할 수 있고 반입(`CARRY_IN`)은 기록하지 않는다. 비우기 전 값은 폐기 이벤트의 변경 전 값에 남는다. 사고 상태는 그대로다.
 */
export function dispose(asset: Asset): Asset {
  assertAction(asset, 'DISPOSE', 'DISPOSED')
  return {
    ...asset, opStatus: 'DISPOSED', holderId: null, sharedOrgId: null, inheritedFrom: null, auditUnchecked: false,
    carryOutAt: null, carryOutReason: null, carryOutMemo: null, carryOutApproverId: null, carryInDueAt: null,
  }
}

/** 자산 목록 사용자 필터의 값 "공용"(03-flows 6 "공용 배정" · 13-321 · 리뷰 R-273) — 사람 id 대신 이 값이면 공용 자산(사용 조직이 있는 자산)만 */
export const SHARED_HOLDER = 'shared'
