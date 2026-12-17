import { describe, expect, it } from 'vitest'
import { applyIncident, nextIncident, type IncidentAction } from './incident'
import type { Asset, IncidentStatus } from './types'

const base: Asset = {
  id: 'a1', version: 0, assetNo: 'NB-2026-0001', serial: null, name: '노트북', classId: null, attrs: {},
  opStatus: 'IN_USE', incidentStatus: 'NONE', auditUnchecked: false, holderId: 'p1',
  cia: { c: 2, i: 2, a: 2 }, ciaSource: 'INHERITED', inheritedFrom: null,
  warrantyUntil: null, eolUntil: null, model: null, osProduct: null, osRelease: null, osEdition: null,
  purchasePrice: null, purchasedAt: null, noReplace: false,
  loanApproverId: null, loanReason: null, loanDueAt: null,
  carryOutAt: null, carryOutReason: null, carryOutMemo: null, carryOutApproverId: null, carryInDueAt: null,
}

/** 03-flows 8 의 사고 상태 전이표를 그대로 옮긴 것. 빈 칸은 거부다. */
const EXPECTED: Record<IncidentStatus, Record<IncidentAction, IncidentStatus | null>> = {
  NONE: { REPORT: 'SUSPECT_LOST', ESCALATE: 'INVESTIGATING', CONFIRM: null, DISMISS: null },
  SUSPECT_LOST: { REPORT: null, ESCALATE: null, CONFIRM: 'LOST', DISMISS: 'NONE' },
  INVESTIGATING: { REPORT: null, ESCALATE: null, CONFIRM: 'LOST', DISMISS: 'NONE' },
  LOST: { REPORT: null, ESCALATE: null, CONFIRM: null, DISMISS: 'NONE' },
}

describe('사고 상태 전이표 — 03-flows 8 의 모든 칸', () => {
  for (const [from, row] of Object.entries(EXPECTED) as [IncidentStatus, Record<IncidentAction, IncidentStatus | null>][]) {
    for (const [action, to] of Object.entries(row) as [IncidentAction, IncidentStatus | null][]) {
      it(`${from} 에서 ${action} → ${to ?? '거부'}`, () => {
        expect(nextIncident(from, action)).toBe(to)
        const asset = { ...base, incidentStatus: from }
        if (to) expect(applyIncident(asset, action).incidentStatus).toBe(to)
        else expect(() => applyIncident(asset, action)).toThrow()
      })
    }
  }
})

describe('사고 상태와 다른 축', () => {
  it('폐기된 자산은 신고하지 않는다', () => {
    expect(() => applyIncident({ ...base, opStatus: 'DISPOSED' }, 'REPORT')).toThrow(/폐기/)
  })

  it('운영 상태는 그대로다 — 분실이어도 사용 중은 사용 중', () => {
    expect(applyIncident({ ...base, incidentStatus: 'SUSPECT_LOST' }, 'CONFIRM').opStatus).toBe('IN_USE')
  })

  it('판정을 마치면 실사 미확인 표시를 내린다 — 확정이든 종결이든', () => {
    const flagged = { ...base, incidentStatus: 'INVESTIGATING' as const, auditUnchecked: true }
    expect(applyIncident(flagged, 'CONFIRM').auditUnchecked).toBe(false)
    expect(applyIncident(flagged, 'DISMISS').auditUnchecked).toBe(false)
  })

  it('신고와 승격은 실사 표시를 건드리지 않는다', () => {
    expect(applyIncident({ ...base, auditUnchecked: true }, 'ESCALATE').auditUnchecked).toBe(true)
    expect(applyIncident({ ...base, auditUnchecked: true }, 'REPORT').auditUnchecked).toBe(true)
  })
})
