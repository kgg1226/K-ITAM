// 개별 구매가 · 취득일 쓰기 — `cost` 의 "구매 정보" 조각이 부른다(02-data-model `asset.purchasePrice`, 03-decisions 7-3,
// 04-architecture "자산의 개별 구매가"). 자산 표는 lifecycle 의 것이고 cost(층 2)는 직접 쓰지 않는다 — 분실 신고가
// changeIncident 를 거치는 것과 같다. 값 변경과 이력(`asset_event` 의 `FIELD_CHANGE`, 전 · 후에 자산 전체)이 한
// 트랜잭션이다(절대 규칙 6). 권한 판정은 부르는 service 가 한다.
import type { AssetEventRepo, AssetRepo, UnitOfWork } from '@/core/domain/asset/repo'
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
  /** 구매 정보 가져오기(03-flows 14-2)는 `csv` 로 적고 `after.via = "import"` 를 단다. 없으면 화면 쓰기(`ui`). */
  via?: 'import'
}

export async function changePurchase(uow: UnitOfWork, input: PurchaseInput): Promise<{ before: Asset; after: Asset }> {
  return uow.run((repos) => changePurchaseIn(repos, input))
}

/**
 * 이미 열린 트랜잭션 위에서 쓴다 — 자산을 등록한 **같은 트랜잭션**에서 등록 칸의 취득일을 개별 취득일로 쓸 때(03-decisions 13-198 · 리뷰 R-112,
 * `onCreate.asset`). 값 변경과 이력이 등록과 한 경계다(절대 규칙 6).
 */
export async function changePurchaseIn(
  { asset: repo, event }: { asset: AssetRepo; event: AssetEventRepo }, input: PurchaseInput,
): Promise<{ before: Asset; after: Asset }> {
  const before = await repo.findById(input.assetId)
  if (!before) throw new NotFound(input.assetId)
  if (before.purchasePrice === input.purchasePrice && before.purchasedAt === input.purchasedAt) {
    throw new Invalid('변경된 것이 없습니다.')
  }
  const after: Asset = { ...before, version: input.version, purchasePrice: input.purchasePrice, purchasedAt: input.purchasedAt }
  await repo.save(after)
  await event.append({
    assetId: after.id,
    type: 'FIELD_CHANGE',
    before,
    after: input.via === 'import' ? { ...after, version: input.version + 1, via: 'import' } : { ...after, version: input.version + 1 },
    actorId: input.actorId,
    source: input.via === 'import' ? 'csv' : 'ui',
  })
  return { before, after }
}
