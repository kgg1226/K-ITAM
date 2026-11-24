// 상태 전이 규칙. 순수 함수이며 DB 를 모른다.
// 전이표는 docs/design/03-flows.md 의 "운영 상태 전이표" 가 정본이다.
import { Conflict } from '@/core/domain/errors'
import type { Asset, Cia, OpStatus } from './types'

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

export function canTransition(from: OpStatus, to: OpStatus): boolean {
  return ALLOWED[from].includes(to)
}

function assertTransition(asset: Asset, to: OpStatus) {
  if (!canTransition(asset.opStatus, to)) {
    throw new Conflict(`${asset.opStatus} 에서 ${to} 로는 바꿀 수 없습니다.`)
  }
}

export function canAssign(asset: Asset): boolean {
  return canTransition(asset.opStatus, 'IN_USE') && asset.incidentStatus === 'NONE'
}

/** 배정. 사용자의 직무 등급을 자산에 복사하고 출처를 남긴다. */
export function assign(
  asset: Asset,
  holderId: string,
  grade: { cia: Cia; jobRoleId: string } | null,
): Asset {
  assertTransition(asset, 'IN_USE')
  if (asset.incidentStatus !== 'NONE') {
    throw new Conflict(`사고 상태가 ${asset.incidentStatus} 인 자산은 할당하지 않습니다.`)
  }
  return {
    ...asset,
    holderId,
    opStatus: 'IN_USE',
    // 직무가 없으면 물려받을 등급이 없다. 재고 등급을 그대로 둔다.
    cia: grade ? grade.cia : asset.cia,
    ciaSource: grade ? 'INHERITED' : asset.ciaSource,
    inheritedFrom: grade ? grade.jobRoleId : null,
  }
}

export function acceptReturn(asset: Asset): Asset {
  assertTransition(asset, 'WIPE_REQUIRED')
  // 등급을 낮추지 않는다. 초기화 전까지 기기에 데이터가 남아 있다.
  return { ...asset, opStatus: 'WIPE_REQUIRED' }
}

export function completeWipe(asset: Asset): Asset {
  assertTransition(asset, 'IN_STOCK')
  // 이 시점에 비로소 등급이 떨어진다.
  return {
    ...asset,
    opStatus: 'IN_STOCK',
    holderId: null,
    cia: STOCK_CIA,
    ciaSource: 'INHERITED',
    inheritedFrom: null,
  }
}

/** 수리 입고. 사용자와 등급은 그대로 둔다 — 수리 중에도 그 사람의 자산이고 데이터도 남아 있다. */
export function repairIn(asset: Asset): Asset {
  assertTransition(asset, 'REPAIR')
  return { ...asset, opStatus: 'REPAIR' }
}

/**
 * 수리 완료. 원래 사용자에게 돌려주거나 회수 절차를 탄다.
 * 재고·폐기로 바로 갈 수 없다 — 초기화를 건너뛰는 샛길이 생긴다.
 */
export function repairOut(asset: Asset, to: 'IN_USE' | 'WIPE_REQUIRED'): Asset {
  assertTransition(asset, to)
  if (to === 'IN_USE' && !asset.holderId) {
    throw new Conflict('사용자가 없어 사용 중으로 돌릴 수 없습니다. 회수 절차를 타세요.')
  }
  return { ...asset, opStatus: to }
}

/** 폐기. 데이터가 남은 채로 폐기되지 않도록 사용 중에서 바로 올 수 없다. */
export function dispose(asset: Asset): Asset {
  assertTransition(asset, 'DISPOSED')
  return { ...asset, opStatus: 'DISPOSED', holderId: null, inheritedFrom: null }
}
