import { describe, expect, it } from 'vitest'
import { checksWithoutTargetOf, type CheckTargetProbe } from './slots'
import { slots } from '@/modules'

// 정기 점검 업무의 대상이 있는가(04-architecture `checkTargets`, 03-decisions 13-326 ① · 리뷰 R-278). DB 없이 가짜 등록으로 부르기만 본다.
describe('checksWithoutTarget — 대상을 판정하는 업무만, 건 모듈은 하나', () => {
  const probe = (has: boolean): (() => Promise<CheckTargetProbe>) => async () => async () => has

  it('대상이 없다고 답한 업무만 돌려주고, 묻지 않은 업무 · 판정 업무가 아닌 것은 부르지 않는다', async () => {
    expect([...await checksWithoutTargetOf([{ id: 'classification', checkTargets: { REMOVABLE_MEDIA_REVIEW: probe(false) } }], ['REMOVABLE_MEDIA_REVIEW', 'CARRY_REVIEW'])])
      .toEqual(['REMOVABLE_MEDIA_REVIEW'])
    expect([...await checksWithoutTargetOf([{ id: 'classification', checkTargets: { REMOVABLE_MEDIA_REVIEW: probe(true) } }], ['REMOVABLE_MEDIA_REVIEW'])]).toEqual([])
    // 그 줄을 볼 수 없는 사람(업무 목록에 없음)에게는 묻지 않는다 — 등록이 없어도 막지 않는다
    expect([...await checksWithoutTargetOf([{ id: 'cost' }], ['LOG_REVIEW'])]).toEqual([])
  })

  it('건 모듈이 없거나 둘이면 막는다 — 판정이 비거나 두 벌이 되지 않게', async () => {
    await expect(checksWithoutTargetOf([{ id: 'cost' }], ['REMOVABLE_MEDIA_REVIEW'])).rejects.toThrow('0개')
    const two = [{ id: 'classification', checkTargets: { REMOVABLE_MEDIA_REVIEW: probe(true) } }, { id: 'lifecycle', checkTargets: { REMOVABLE_MEDIA_REVIEW: probe(true) } }]
    await expect(checksWithoutTargetOf(two, ['REMOVABLE_MEDIA_REVIEW'])).rejects.toThrow('2개')
  })

  it('실제 등록 — 보조저장매체 실태 점검은 classification 하나가 판정한다', () => {
    expect(slots.filter((s) => s.checkTargets?.REMOVABLE_MEDIA_REVIEW).map((s) => s.id)).toEqual(['classification'])
    // 주요 직무자 재검토는 directory 하나(리뷰 R-255)
    expect(slots.filter((s) => s.checkTargets?.KEY_ROLE_REVIEW).map((s) => s.id)).toEqual(['directory'])
  })
})
