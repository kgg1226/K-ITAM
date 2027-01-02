import { describe, expect, it } from 'vitest'
import { INCIDENT_KINDS } from '@/core/domain/asset/incident'
import { incidentEventName, incidentTag } from './ko'

// 분실 외 사고의 표시(03-decisions 13-412 · 리뷰 R-366) — 종류 다섯 개를 모두 본다
describe('incidentTag · incidentEventName', () => {
  const OTHER: Record<string, string> = { MALWARE: '악성코드', LEAK: '유출 의심', CARRY: '무단 반출', OTHER: '기타' }

  it('종류가 분실이거나 빈 이전 기록이면 사고 상태 말', () => {
    for (const kind of ['LOSS', null, undefined]) {
      expect(incidentTag('SUSPECT_LOST', kind)).toBe('분실 의심')
      expect(incidentTag('INVESTIGATING', kind)).toBe('조사 중')
      expect(incidentTag('LOST', kind)).toBe('분실')
      expect(incidentEventName('LOST_REPORT', kind)).toBeNull()
      expect(incidentEventName('LOST_CONFIRM', kind)).toBeNull()
      expect(incidentEventName('LOST_DISMISS', kind)).toBeNull()
    }
  })

  it('분실 외 네 종류는 "사고 · 종류" 와 "사고 신고 · 종류" · "조치 완료 · 종류" · "사고 종결 · 종류"', () => {
    for (const kind of INCIDENT_KINDS.filter((k) => k !== 'LOSS')) {
      expect(incidentTag('SUSPECT_LOST', kind)).toBe(`사고 · ${OTHER[kind]}`)
      expect(incidentEventName('LOST_REPORT', kind)).toBe(`사고 신고 · ${OTHER[kind]}`)
      expect(incidentEventName('LOST_CONFIRM', kind)).toBe(`조치 완료 · ${OTHER[kind]}`)
      expect(incidentEventName('LOST_DISMISS', kind)).toBe(`사고 종결 · ${OTHER[kind]}`)
    }
    expect(INCIDENT_KINDS).toHaveLength(5)
  })

  it('사고가 없으면 빈 글, 사고 이력이 아니면 null, 모르는 종류는 분실로 읽는다', () => {
    expect(incidentTag('NONE', 'MALWARE')).toBe('')
    expect(incidentEventName('ASSIGN', 'MALWARE')).toBeNull()
    expect(incidentEventName('AUDIT_ESCALATE', 'MALWARE')).toBeNull()
    expect(incidentTag('SUSPECT_LOST', 'XYZ')).toBe('분실 의심')
  })
})
