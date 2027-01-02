// 분류 옮기기(03-flows 20)와 분류 삭제가 그 분류에 붙은 자산을 본다.
//
// asset 은 lifecycle(층 1)의 표이고 classification 은 층 0 이라 위층의 reads 를 부를 수 없다.
// 다른 모듈의 표를 써야 하면 공통 유스케이스(core/app)를 거친다(rulebook 01-structure "층 규칙").
// 읽기만 한다. 옮기기는 자산 행을 고치지 않는다 — 분류 코드와 자산번호 · 속성 값은 그대로다.
// 분류 삭제도 이 창구로 센다(01-structure R-24) — 한 모듈이 같은 표를 두 방식으로 읽지 않는다.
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

/**
 * 이 분류에 붙은 자산 수. 폐기한 자산도 센다 — 폐기해도 분류를 가리킨다.
 * 옮기기는 새 상위가 "자산이 붙은 말단" 인지 보고(03-flows 20), 삭제는 "N건 있어 지울 수 없습니다" 를 만든다.
 */
export async function countAssetsInClass(db: Db, classId: string): Promise<number> {
  return db.asset.count({ where: { classId } })
}

/** 분류 하나에 붙은 자산 수와 그중 폐기 수. `total` 은 폐기를 넣는다. */
export type ClassAssetCount = { total: number; disposed: number }

/**
 * 이 분류에 직접 붙은 자산 수와 폐기 수(03-flows 20 "하위 분류를 추가할 때", 리뷰 R-425). 하위 분류를 추가하는 트랜잭션과
 * 이동의 거절 문장이 "n대(폐기 m대 포함)" 를 만든다. 폐기도 센다 — 폐기한 자산의 분류는 바꿀 수 없다.
 */
export async function countAssetsOfClass(db: Db, classId: string): Promise<ClassAssetCount> {
  const [total, disposed] = await Promise.all([
    db.asset.count({ where: { classId } }),
    db.asset.count({ where: { classId, opStatus: 'DISPOSED' } }),
  ])
  return { total, disposed }
}

/**
 * 분류마다 직접 붙은 자산 수와 폐기 수(폐기 포함). 분류 트리가 분류 추가 칸의 안내를 바로 보이려고 함께 보낸다(리뷰 R-425).
 * 자산이 없는 분류는 맵에 없다.
 */
export async function countAssetsByClass(db: Db): Promise<Map<string, ClassAssetCount>> {
  const rows = await db.asset.groupBy({
    by: ['classId', 'opStatus'], where: { classId: { not: null } }, _count: { _all: true },
  })
  const out = new Map<string, ClassAssetCount>()
  for (const r of rows) {
    const c = out.get(r.classId!) ?? { total: 0, disposed: 0 }
    c.total += r._count._all
    if (r.opStatus === 'DISPOSED') c.disposed += r._count._all
    out.set(r.classId!, c)
  }
  return out
}

/** 속성 정의 수정(리뷰 R-43)이 보는 자산 한 줄 — 번호 · 분류 · 속성 값 · 폐기 여부 */
export type AssetValueRow = { id: string; assetNo: string; classId: string; attrs: Record<string, unknown>; disposed: boolean }

/**
 * 이 분류들에 붙은 자산의 번호 · 분류 · 속성 값 · **폐기 여부**. 속성 정의 수정 칸과 자산 목록의 "값이 빈 자산" 거르기가 쓴다
 * (03-decisions 13-69 · 13-95). 폐기한 자산도 넣는다 — 타입 · 선택지 검사는 폐기를 넣어 세고 필수 검사는 뺀다. 그 판정은
 * classification 의 규칙 함수 하나가 한다. 폐기를 가르는 기준은 `opStatus = 'DISPOSED'` 하나다(13-95 조건 4).
 */
export async function listAssetValuesInClasses(db: Db, classIds: string[]): Promise<AssetValueRow[]> {
  if (classIds.length === 0) return []
  const rows = await db.asset.findMany({
    where: { classId: { in: classIds } },
    select: { id: true, assetNo: true, classId: true, attrs: true, opStatus: true },
    orderBy: { assetNo: 'asc' },
  })
  return rows.map((r) => ({
    id: r.id, assetNo: r.assetNo, classId: r.classId!,
    attrs: r.attrs && typeof r.attrs === 'object' && !Array.isArray(r.attrs) ? (r.attrs as Record<string, unknown>) : {},
    disposed: r.opStatus === 'DISPOSED',
  }))
}
