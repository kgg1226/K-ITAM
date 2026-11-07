// 사고 상태 유스케이스 — 분실 신고·판정(loss)과 실사 승격(inventory-audit)이 함께 쓴다.
// 두 모듈 모두 자산(lifecycle 의 표)보다 위 층이라 자산을 직접 고치지 않고 여기를 거친다(rulebook 01).
// 상태 변경과 이력 기록이 한 트랜잭션이다 — 절대 규칙 6.
import type { UnitOfWork } from '@/core/domain/asset/repo'
import type { Asset } from '@/core/domain/asset/types'
import { applyIncident, INCIDENT_EVENT, type IncidentAction } from '@/core/domain/asset/incident'
import { NotFound } from '@/core/domain/errors'

export type IncidentInput = {
  assetId: string
  action: IncidentAction
  actorId: string | null
  /** 사람이 적은 사유. 신고·판정은 받고, 실사 승격(system)은 비운다. */
  note: string | null
  source: 'ui' | 'system'
  /** 그 사이 자산이 바뀌었으면 거부한다 — 화면이 본 상태로 판정하지 않게. 시스템 작업은 비운다. */
  version?: number
}

export async function changeIncident(uow: UnitOfWork, input: IncidentInput): Promise<{ before: Asset; after: Asset }> {
  return uow.run(async ({ asset: repo, event }) => {
    const before = await repo.findById(input.assetId)
    if (!before) throw new NotFound(input.assetId)
    const after = applyIncident(
      input.version === undefined ? before : { ...before, version: input.version },
      input.action,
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
    return { before, after }
  })
}
