// 공용 자산의 사용 조직(03-flows 6 "공용 배정", 03-decisions 13-321 · 리뷰 R-273).
// asset 은 코어 테이블이므로 조직 쪽(directory, 층 0)이 공용 자산을 세는 창구를 코어에 둔다.
import type { Prisma } from '@prisma/client'

/**
 * 그 조직을 사용 조직으로 둔 공용 자산 수(폐기 포함 — 폐기는 사용 조직을 비우므로 실제로는 0).
 * 조직 삭제가 같은 트랜잭션에서 막는다 — 외래 키는 RESTRICT 라 세지 않고 지우면 오류가 난다(리뷰 385).
 */
export async function countSharedAssetsOfOrgTx(tx: Pick<Prisma.TransactionClient, 'asset'>, orgId: string): Promise<number> {
  return tx.asset.count({ where: { sharedOrgId: orgId } })
}
