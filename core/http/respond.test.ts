import { describe, expect, it } from 'vitest'
import { TransitionDenied } from '@/core/domain/errors'
import {
  ACTION_FROM, acceptReturn, assign, completeWipe, dispose, repairIn, repairOut, type OpAction,
} from '@/core/domain/asset/rules'
import type { Asset, IncidentStatus, OpStatus } from '@/core/domain/asset/types'
import { toResponse } from './respond'

/**
 * 전이 오류가 화면에 닿는 문장(리뷰 50). 규칙은 코드만 던지고(core/domain), api 응답 한 곳이 core/locales 의
 * `transitionText` 로 문장을 만든다. 모든 상태 × 모든 동작 × 사고 상태를 실제 규칙 함수로 돌려, 막힌 것마다 본다.
 */

const base: Asset = {
  id: 'a1', version: 0, assetNo: 'NB-0001', serial: null, name: '테스트 노트북',
  classId: null, attrs: {}, opStatus: 'IN_STOCK', incidentStatus: 'NONE', incidentKind: null, auditUnchecked: false, repairAfterReturn: false,
  holderId: 'p1',
  sharedOrgId: null, cia: { c: 1, i: 1, a: 1 }, ciaSource: 'INHERITED', inheritedFrom: null,
  warrantyUntil: null, eolUntil: null,
  model: null, osProduct: null, osRelease: null, osEdition: null, osDetail: null, osDetailAt: null,
  purchasePrice: null, purchasedAt: null, noReplace: false,
  loanApproverId: null, loanReason: null, loanDueAt: null,
  carryOutAt: null, carryOutReason: null, carryOutMemo: null, carryOutApproverId: null, carryInDueAt: null,
}
const STATUSES: OpStatus[] = ['IN_STOCK', 'IN_USE', 'WIPE_REQUIRED', 'REPAIR', 'DISPOSED']
const INCIDENTS: IncidentStatus[] = ['NONE', 'SUSPECT_LOST', 'INVESTIGATING', 'LOST']
const RUN: Record<OpAction, (a: Asset) => unknown> = {
  ASSIGN: (a) => assign(a, 'p2', null),
  RETURN: acceptReturn,
  WIPE_DONE: completeWipe,
  REPAIR_IN: repairIn,
  REPAIR_OUT: (a) => repairOut(a, 'WIPE_REQUIRED'),
  DISPOSE: dispose,
}

async function messageOf(fn: () => unknown): Promise<{ status: number; message: string } | null> {
  try { fn() } catch (e) {
    if (!(e instanceof TransitionDenied)) throw e
    const res = toResponse(e)
    return { status: res.status, message: ((await res.json()) as { message: string }).message }
  }
  return null
}

describe('상태 전이 오류의 문장 — 화면의 말, 영문 상태 코드 없음', () => {
  it('막힌 모든 경우가 409 이고, 문장에 영문 대문자 코드([A-Z_]{3,})가 없다', async () => {
    let seen = 0
    for (const opStatus of STATUSES) {
      for (const incidentStatus of INCIDENTS) {
        for (const action of Object.keys(RUN) as OpAction[]) {
          const r = await messageOf(() => RUN[action]({ ...base, opStatus, incidentStatus }))
          if (!r) continue
          seen++
          expect(r.status, `${opStatus}/${incidentStatus}/${action}`).toBe(409)
          expect(r.message, `${opStatus}/${incidentStatus}/${action}`).not.toMatch(/[A-Z_]{3,}/)
          expect(r.message).toMatch(/[가-힣]/)
        }
      }
    }
    // 5 상태 × 4 사고 × 6 동작 = 120 중 막히는 것이 실제로 있어야 테스트가 뜻이 있다
    expect(seen).toBeGreaterThan(60)
  })

  it('무엇을 할 수 있는 상태인지와 지금 상태를 말한다', async () => {
    expect((await messageOf(() => RUN.ASSIGN({ ...base, opStatus: 'IN_USE' })))?.message)
      .toBe('재고인 자산만 할당할 수 있습니다. 지금 상태는 사용 중입니다.')
    expect((await messageOf(() => RUN.ASSIGN({ ...base, opStatus: 'REPAIR' })))?.message)
      .toBe('재고인 자산만 할당할 수 있습니다. 지금 상태는 수리 중입니다.')
    expect((await messageOf(() => RUN.RETURN({ ...base, opStatus: 'IN_STOCK' })))?.message)
      .toBe('사용 중인 자산만 회수 접수할 수 있습니다. 지금 상태는 재고입니다.')
    expect((await messageOf(() => RUN.DISPOSE({ ...base, opStatus: 'IN_USE' })))?.message)
      .toBe('재고 · 초기화 필요인 자산만 폐기할 수 있습니다. 지금 상태는 사용 중입니다.')
    expect((await messageOf(() => RUN.REPAIR_IN({ ...base, opStatus: 'DISPOSED' })))?.message)
      .toBe('재고 · 사용 중 · 초기화 필요인 자산만 수리 입고할 수 있습니다. 지금 상태는 폐기입니다.')
  })

  it('분실 처리 중인 재고 자산의 할당은 사고 상태를 말한다', async () => {
    expect((await messageOf(() => RUN.ASSIGN({ ...base, incidentStatus: 'SUSPECT_LOST' })))?.message)
      .toBe('분실 의심 상태인 자산은 할당할 수 없습니다. 보안 사고 판정을 먼저 끝내십시오.')
  })

  it('분실 외 사고의 할당 거절은 "사고 · 종류" 로 말한다(13-412 · 리뷰 R-366)', async () => {
    expect((await messageOf(() => RUN.ASSIGN({ ...base, incidentStatus: 'SUSPECT_LOST', incidentKind: 'MALWARE' })))?.message)
      .toBe('사고 · 악성코드 상태인 자산은 할당할 수 없습니다. 보안 사고 판정을 먼저 끝내십시오.')
  })

  it('동작마다 제 동사가 있다 — 동작이 늘었는데 문구를 빠뜨리면 뭉뚱그린 "처리할 수" 로 떨어진다', async () => {
    for (const action of Object.keys(ACTION_FROM) as OpAction[]) {
      const res = toResponse(new TransitionDenied('asset', action, 'DISPOSED', ACTION_FROM[action]))
      expect(((await res.json()) as { message: string }).message, action).not.toContain('처리할 수')
    }
  })
})
