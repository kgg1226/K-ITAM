import type { UnitOfWork } from '@/core/domain/asset/repo'
import type { Cia } from '@/core/domain/asset/types'
import { assign } from '@/core/domain/asset/rules'
import { NotFound } from '@/core/domain/errors'

/**
 * 배정 유스케이스.
 * 상태 변경과 이력 기록이 하나의 트랜잭션 안에서 끝난다.
 * 둘 중 하나라도 실패하면 둘 다 되돌아간다.
 */
export async function assignAsset(
  uow: UnitOfWork,
  input: {
    assetId: string
    holderId: string
    /** 사용자의 직무 등급과 그 직무. 직무가 없으면 null. */
    grade: { cia: Cia; jobRoleId: string } | null
    actorId: string
  },
) {
  return uow.run(async ({ asset: repo, event }) => {
    const before = await repo.findById(input.assetId)
    if (!before) throw new NotFound(input.assetId)

    const after = assign(before, input.holderId, input.grade)

    await repo.save(after)
    await event.append({
      assetId: after.id,
      type: 'ASSIGN',
      before,
      after,
      actorId: input.actorId,
      source: 'ui',
    })

    return after
  })
}
