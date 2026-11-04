import type { Asset, Cia } from './types'

const STOCK_CIA: Cia = { c: 1, i: 1, a: 1 }

export function canAssign(asset: Asset): boolean {
  return asset.opStatus === 'IN_STOCK' && asset.incidentStatus === 'NONE'
}

export function assign(asset: Asset, holderId: string, holderCia: Cia): Asset {
  if (!canAssign(asset)) {
    throw new Error(`배정할 수 없는 상태입니다: ${asset.opStatus} / ${asset.incidentStatus}`)
  }
  return {
    ...asset,
    holderId,
    opStatus: 'IN_USE',
    cia: holderCia,
    ciaSource: 'INHERITED',
  }
}

export function acceptReturn(asset: Asset): Asset {
  if (asset.opStatus !== 'IN_USE') {
    throw new Error(`사용 중인 자산만 회수할 수 있습니다: ${asset.opStatus}`)
  }
  // 등급을 낮추지 않는다. 초기화 전까지 기기에 데이터가 남아 있다.
  return { ...asset, opStatus: 'WIPE_PENDING' }
}

export function completeWipe(asset: Asset): Asset {
  if (asset.opStatus !== 'WIPE_PENDING') {
    throw new Error(`초기화 대기 상태가 아닙니다: ${asset.opStatus}`)
  }
  // 이 시점에 비로소 등급이 떨어진다.
  return {
    ...asset,
    opStatus: 'IN_STOCK',
    holderId: null,
    cia: STOCK_CIA,
    ciaSource: 'INHERITED',
  }
}
