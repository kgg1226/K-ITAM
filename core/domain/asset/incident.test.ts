import { describe, expect, it } from 'vitest'
import { applyIncident, incidentKindOf, nextIncident, type IncidentAction } from './incident'
import type { Asset, IncidentStatus } from './types'

const base: Asset = {
  id: 'a1', version: 0, assetNo: 'NB-2026-0001', serial: null, name: '노트북', classId: null, attrs: {},
  opStatus: 'IN_USE', incidentStatus: 'NONE', incidentKind: null, auditUnchecked: false, repairAfterReturn: false, holderId: 'p1',
  sharedOrgId: null,
  cia: { c: 2, i: 2, a: 2 }, ciaSource: 'INHERITED', inheritedFrom: null,
  warrantyUntil: null, eolUntil: null, model: null, osProduct: null, osRelease: null, osEdition: null, osDetail: null, osDetailAt: null,
  purchasePrice: null, purchasedAt: null, noReplace: false,
  loanApproverId: null, loanReason: null, loanDueAt: null,
  carryOutAt: null, carryOutReason: null, carryOutMemo: null, carryOutApproverId: null, carryInDueAt: null,
}

/** 03-flows 8 의 사고 상태 전이표를 그대로 옮긴 것. 빈 칸은 거부다. */
const EXPECTED: Record<IncidentStatus, Record<IncidentAction, IncidentStatus | null>> = {
  NONE: { REPORT: 'SUSPECT_LOST', ESCALATE: 'INVESTIGATING', CONFIRM: null, DISMISS: null, TO_DRILL: null },
  SUSPECT_LOST: { REPORT: null, ESCALATE: null, CONFIRM: 'LOST', DISMISS: 'NONE', TO_DRILL: 'NONE' },
  INVESTIGATING: { REPORT: null, ESCALATE: null, CONFIRM: 'LOST', DISMISS: 'NONE', TO_DRILL: null },
  LOST: { REPORT: null, ESCALATE: null, CONFIRM: null, DISMISS: 'NONE', TO_DRILL: null },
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

describe('훈련으로 변경 — 13-368 ⑤ · R-289', () => {
  it('분실 의심을 없음으로 돌리고 종류를 비우며, 판정이 아니라 실사 미확인 표시는 그대로 둔다', () => {
    const a = applyIncident({ ...base, incidentStatus: 'SUSPECT_LOST', incidentKind: 'LEAK', auditUnchecked: true }, 'TO_DRILL')
    expect(a.incidentStatus).toBe('NONE')
    expect(a.incidentKind).toBeNull()
    expect(a.auditUnchecked).toBe(true)
  })

  it('실사 승격(조사 중) · 분실 확정은 훈련으로 바꾸지 않는다', () => {
    expect(() => applyIncident({ ...base, incidentStatus: 'INVESTIGATING' }, 'TO_DRILL')).toThrow()
    expect(() => applyIncident({ ...base, incidentStatus: 'LOST' }, 'TO_DRILL')).toThrow()
  })
})

describe('사고 종류 — 13-286 · R-240', () => {
  it('신고는 고른 종류를 적는다', () => {
    const a = applyIncident(base, 'REPORT', 'MALWARE')
    expect(a.incidentStatus).toBe('SUSPECT_LOST')
    expect(a.incidentKind).toBe('MALWARE')
  })

  it('종류를 주지 않은 신고는 분실이다', () => {
    expect(applyIncident(base, 'REPORT').incidentKind).toBe('LOSS')
  })

  it('실사 승격은 언제나 분실이다', () => {
    expect(applyIncident(base, 'ESCALATE', 'LEAK').incidentKind).toBe('LOSS')
  })

  it('분실 확정은 분실 상태로 남는다', () => {
    const a = applyIncident({ ...base, incidentStatus: 'INVESTIGATING', incidentKind: 'LOSS' }, 'CONFIRM')
    expect(a.incidentStatus).toBe('LOST')
    expect(a.incidentKind).toBe('LOSS')
  })

  it.each(['MALWARE', 'LEAK', 'CARRY', 'OTHER'] as const)('%s 조치 완료는 사고 없음으로 돌아가고 종류를 지운다', (k) => {
    const a = applyIncident({ ...base, incidentStatus: 'SUSPECT_LOST', incidentKind: k }, 'CONFIRM')
    expect(a.incidentStatus).toBe('NONE')
    expect(a.incidentKind).toBeNull()
  })

  it('종결은 종류를 지운다', () => {
    const a = applyIncident({ ...base, incidentStatus: 'SUSPECT_LOST', incidentKind: 'LEAK' }, 'DISMISS')
    expect(a.incidentStatus).toBe('NONE')
    expect(a.incidentKind).toBeNull()
  })

  it('종류가 없는 예전 기록은 분실로 읽는다', () => {
    expect(incidentKindOf({})).toBe('LOSS')
    expect(incidentKindOf({ incidentKind: 'CARRY' })).toBe('CARRY')
    expect(incidentKindOf({ incidentKind: 'XYZ' })).toBe('LOSS')
  })
})
