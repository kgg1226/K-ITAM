// 개별 구매가 · 취득일 쓰기 — `cost` 의 "구매 정보" 조각이 부른다(02-data-model `asset.purchasePrice`, 03-decisions 7-3,
// 04-architecture "자산의 개별 구매가"). 자산 표는 lifecycle 의 것이고 cost(층 2)는 직접 쓰지 않는다 — 분실 신고가
// changeIncident 를 거치는 것과 같다. 값 변경과 이력(`asset_event` 의 `FIELD_CHANGE`, 전 · 후에 자산 전체)이 한
// 트랜잭션이다(절대 규칙 6). 권한 판정은 부르는 service 가 한다.
import type { UnitOfWork } from '@/core/domain/asset/repo'
import type { Asset } from '@/core/domain/asset/types'
import { Invalid, NotFound } from '@/core/domain/errors'

export type PurchaseInput = {
  assetId: string
  /** 원 단위 정수 문자열. 비우면 개별 구매가를 지운다. */
  purchasePrice: string | null
  purchasedAt: string | null
  actorId: string
  /** 화면이 본 자산의 version — 그 사이 바뀌었으면 거부한다. */
  version: number
}

export async function changePurchase(uow: UnitOfWork, input: PurchaseInput): Promise<{ before: Asset; after: Asset }> {
  return uow.run(async ({ asset: repo, event }) => {
    const before = await repo.findById(input.assetId)
    if (!before) throw new NotFound(input.assetId)
    if (before.purchasePrice === input.purchasePrice && before.purchasedAt === input.purchasedAt) {
      throw new Invalid('바뀐 것이 없습니다.')
    }
    const after: Asset = { ...before, version: input.version, purchasePrice: input.purchasePrice, purchasedAt: input.purchasedAt }
    await repo.save(after)
    await event.append({
      assetId: after.id,
      type: 'FIELD_CHANGE',
      before,
      after: { ...after, version: input.version + 1 },
      actorId: input.actorId,
      source: 'ui',
    })
    return { before, after }
  })
}
