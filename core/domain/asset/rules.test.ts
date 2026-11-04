import { describe, expect, it } from 'vitest'
import { acceptReturn, assign, canAssign, completeWipe } from './rules'
import type { Asset, Cia } from './types'

const base: Asset = {
  id: 'a1', version: 0, assetNo: 'NB-0001', serial: 'SN1', name: 'MacBook Pro 14',
  attrs: {}, opStatus: 'IN_STOCK', incidentStatus: 'NONE', auditFlag: false,
  holderId: null, cia: { c: 1, i: 1, a: 1 }, ciaSource: 'INHERITED',
}
const high: Cia = { c: 3, i: 2, a: 3 }

describe('자산 상태 전이', () => {
  it('재고 자산만 배정된다', () => {
    expect(canAssign(base)).toBe(true)
    expect(canAssign({ ...base, opStatus: 'IN_USE' })).toBe(false)
    expect(canAssign({ ...base, incidentStatus: 'LOST' })).toBe(false)
  })

  it('배정하면 보유자의 직무 등급을 물려받는다', () => {
    const r = assign(base, 'p1', high)
    expect(r.opStatus).toBe('IN_USE')
    expect(r.holderId).toBe('p1')
    expect(r.cia).toEqual(high)
    expect(r.ciaSource).toBe('INHERITED')
  })

  it('회수를 접수해도 등급은 유지된다', () => {
    const used = assign(base, 'p1', high)
    const r = acceptReturn(used)
    expect(r.opStatus).toBe('WIPE_PENDING')
    expect(r.cia).toEqual(high)
  })

  it('초기화를 완료한 시점에 등급이 하급으로 돌아간다', () => {
    const r = completeWipe(acceptReturn(assign(base, 'p1', high)))
    expect(r.opStatus).toBe('IN_STOCK')
    expect(r.holderId).toBeNull()
    expect(r.cia).toEqual({ c: 1, i: 1, a: 1 })
  })

  it('순서를 건너뛰면 거부한다', () => {
    expect(() => completeWipe(base)).toThrow()
    expect(() => acceptReturn(base)).toThrow()
  })
})
