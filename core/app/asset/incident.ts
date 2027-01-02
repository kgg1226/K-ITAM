// 사고 상태 유스케이스 — 분실 신고·판정(loss)과 실사 승격(inventory-audit)이 함께 쓴다.
// 두 모듈 모두 자산(lifecycle 의 표)보다 위 층이라 자산을 직접 고치지 않고 여기를 거친다(rulebook 01).
// 상태 변경과 이력 기록이 한 트랜잭션이다 — 절대 규칙 6.
import type { UnitOfWork } from '@/core/domain/asset/repo'
import type { Asset, IncidentKind } from '@/core/domain/asset/types'
import { applyIncident, INCIDENT_EVENT, type IncidentAction } from '@/core/domain/asset/incident'
import { NotFound } from '@/core/domain/errors'

export type IncidentInput = {
  assetId: string
  action: IncidentAction
  actorId: string | null
  /** 사람이 적은 사유. 신고·판정은 받고, 실사 승격(system)은 비운다. */
  note: string | null
  source: 'ui' | 'system'
  /** 신고할 때 고른 사고 종류(03-flows 8, 리뷰 R-240). 다른 동작은 무시한다 */
  kind?: IncidentKind
  /** 그 사이 자산이 바뀌었으면 거부한다 — 화면이 본 상태로 판정하지 않게. 시스템 작업은 비운다. */
  version?: number
}

export async function changeIncident(uow: UnitOfWork, input: IncidentInput): Promise<{ before: Asset; after: Asset }> {
  return uow.run(async ({ asset: repo, event, notice }) => {
    const before = await repo.findById(input.assetId)
    if (!before) throw new NotFound(input.assetId)
    // 되찾음 — 사용자가 그 사이 퇴사했으면 회수 접수와 같이 초기화 필요로(13-461 · 리뷰 R-428). 전후 운영 상태는 이력의 전 · 후에 남는다
    const holderLeft = before.incidentStatus === 'LOST' && input.action === 'DISMISS' && before.holderId !== null
      && (await repo.holderLeft(before.holderId))
    const after = applyIncident(
      input.version === undefined ? before : { ...before, version: input.version },
      input.action,
      input.kind,
      holderLeft,
    )
    await repo.save(after)
    await event.append({
      assetId: after.id,
      type: INCIDENT_EVENT[input.action],
      before,
      after: { ...after, version: after.version + 1 },
      actorId: input.actorId,
      source: input.source,
      note: input.note,
    })
    // 판정(확정 · 종결)이 할 일을 끝낸다 — 같은 트랜잭션에서 알림을 처리 완료로(03-decisions 13-28, 03-flows 17).
    // 분실 신고는 그 자산, 실사 조사 대상은 하루치 묶음이라 조사 중 자산이 0대가 되었을 때만.
    // 훈련으로 변경(03-flows 8 "훈련 ↔ 실제 변경의 처리")도 그 신고의 할 일을 끝낸다
    if (input.action === 'TO_DRILL') await notice.resolve('LOST_REPORTED', after.id)
    // 초기화 필요였던 마지막 자산을 분실로 확정하면 남은 초기화 필요 알림도 처리 완료로 — 다른 경로로 0대가 되었을 때와 같다(13-461)
    if (after.incidentStatus === 'LOST' && before.incidentStatus !== 'LOST' && after.opStatus === 'WIPE_REQUIRED'
      && (await repo.count({ opStatus: 'WIPE_REQUIRED', notLost: true })) === 0) {
      await notice.resolve('WIPE_REQUIRED', null)
    }
    if (input.action === 'CONFIRM' || input.action === 'DISMISS') {
      if (before.incidentStatus === 'SUSPECT_LOST') await notice.resolve('LOST_REPORTED', after.id)
      if (before.incidentStatus === 'INVESTIGATING' && (await repo.count({ incidentStatus: 'INVESTIGATING' })) === 0) {
        await notice.resolve('AUDIT_ESCALATED', null)
      }
    }
    return { before, after }
  })
}
