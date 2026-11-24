import { describe, expect, it } from 'vitest'
import {
  acceptReturn, assign, canAssign, canTransition, completeWipe, dispose, repairIn, repairOut,
} from './rules'
import type { Asset, Cia } from './types'

const base: Asset = {
  id: 'a1', version: 0, assetNo: 'NB-0001', serial: 'SN1', name: 'MacBook Pro 14',
  classId: null, attrs: {}, opStatus: 'IN_STOCK', incidentStatus: 'NONE', auditUnchecked: false,
  holderId: null, cia: { c: 1, i: 1, a: 1 }, ciaSource: 'INHERITED', inheritedFrom: null,
  warrantyUntil: null, eolUntil: null,
  model: null, osProduct: null, osRelease: null, osEdition: null,
  purchasePrice: null, purchasedAt: null,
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

  it('폐기에서 나가는 길은 없다', () => {
    const d = dispose(base)
    expect(canTransition(d.opStatus, 'IN_STOCK')).toBe(false)
    expect(canTransition(d.opStatus, 'IN_USE')).toBe(false)
  })
})
