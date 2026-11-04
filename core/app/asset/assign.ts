import type { UnitOfWork } from '@/core/domain/asset/repo'
import type { Cia } from '@/core/domain/asset/types'
import { assign } from '@/core/domain/asset/rules'

/**
 * 배정 유스케이스.
 * 상태 변경과 이력 기록이 하나의 트랜잭션 안에서 끝난다.
 * 둘 중 하나라도 실패하면 둘 다 되돌아간다.
 */
export async function assignAsset(
  uow: UnitOfWork,
  input: { assetId: string; holderId: string; holderCia: Cia; actorId: string },
) {
  return uow.run(async ({ asset: repo, event }) => {
    const before = await repo.findById(input.assetId)
    if (!before) throw new Error('자산을 찾을 수 없습니다')

    const after = assign(before, input.holderId, input.holderCia)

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
