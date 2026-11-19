// 분류 옮기기(03-flows 20)가 영향을 받는 자산을 본다.
//
// asset 은 lifecycle(층 1)의 표이고 classification 은 층 0 이라 위층의 reads 를 부를 수 없다.
// 다른 모듈의 표를 써야 하면 공통 유스케이스(core/app)를 거친다(rulebook 01-structure "층 규칙").
// 읽기만 한다. 옮기기는 자산 행을 고치지 않는다 — 분류 코드와 자산번호 · 속성 값은 그대로다.
import type { Prisma } from '@prisma/client'

/** `prisma` 또는 `$transaction` 의 `tx`. 옮기기는 자기 트랜잭션 안에서 다시 확인한다. */
type Db = Prisma.TransactionClient

export type AssetAttrsRow = { classId: string; attrs: Record<string, unknown> }

/**
 * 이 분류들에 붙은 자산의 분류와 속성 값. 폐기한 자산도 넣는다 — 폐기해도 분류를 가리킨다.
 * 미리보기가 "값이 보관되는 자산 수" 와 "값이 빈 자산 수" 를 센다.
 */
export async function listAssetAttrsInClasses(db: Db, classIds: string[]): Promise<AssetAttrsRow[]> {
  if (classIds.length === 0) return []
  const rows = await db.asset.findMany({
    where: { classId: { in: classIds } },
    select: { classId: true, attrs: true },
  })
  return rows.map((r) => ({
    classId: r.classId!,
    attrs: r.attrs && typeof r.attrs === 'object' && !Array.isArray(r.attrs)
      ? (r.attrs as Record<string, unknown>)
      : {},
  }))
}

/** 이 분류에 붙은 자산 수. 폐기한 자산도 센다. 새 상위가 "자산이 붙은 말단" 인지 본다(03-flows 20). */
export async function countAssetsInClass(db: Db, classId: string): Promise<number> {
  return db.asset.count({ where: { classId } })
}
