// 다른 모듈에 공개하는 읽기 전용 창구. 쓰기는 공개하지 않는다.
import { prisma } from '@/core/infra/db'
import { dayOf, daysBetween, kstToday } from '@/core/domain/day'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadAsset } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'

// 공개 함수가 돌려주는 타입도 여기서 내보낸다.
export type { AssetRowDto, DashboardDto, OpStatus } from './dto'

function requireRead(ctx: Ctx) {
  if (!canReadAsset(ctx)) throw new NotFound()
}

/** 어느 사람이 들고 있는 자산 수. 퇴사 처리와 실사에서 쓴다. */
export async function countHeldByPerson(ctx: Ctx, personId: string): Promise<number> {
  requireRead(ctx)
  return prisma.asset.count({
    where: { holderId: personId, opStatus: { not: 'DISPOSED' } },
  })
}

/**
 * 여러 자산의 이름을 한 번에. 계약 대상에 자산이 들어가므로 cost 가 쓴다.
 * 자산번호를 함께 보여주지 않으면 같은 이름이 여럿일 때 구분되지 않는다.
 */
export async function listAssetLabels(
  ctx: Ctx,
  ids: string[],
): Promise<Map<string, string>> {
  requireRead(ctx)
  if (ids.length === 0) return new Map()
  const rows = await prisma.asset.findMany({
    where: { id: { in: [...new Set(ids)] } },
    select: { id: true, assetNo: true, name: true },
  })
  return new Map(rows.map((r) => [r.id, `${r.assetNo} ${r.name}`]))
}

/** 어느 분류를 쓰는 자산 수. 분류 삭제를 막는 근거가 된다. */
export async function countByClass(ctx: Ctx, classId: string): Promise<number> {
  requireRead(ctx)
  return prisma.asset.count({ where: { classId } })
}

/** 보증 만료가 가까운 자산. 만료 알림(expiry, 층 3)이 날마다 센다. */
export type WarrantyDueDto = {
  assetId: string
  assetNo: string
  name: string
  /** 'YYYY-MM-DD' */
  on: string
  /** 오늘 기준 남은 날. 지난 건은 음수. */
  days: number
}

/**
 * 보증 만료가 `withinDays` 안인 자산. **지난 것도 넣는다** — 놓친 것이
 * 알림에서 조용히 사라지면 그것이 가장 위험하다(계약 갱신과 같은 규칙).
 * 폐기된 자산은 뺀다.
 */
export async function listWarrantyDue(
  ctx: Ctx,
  withinDays = 60,
): Promise<WarrantyDueDto[]> {
  requireRead(ctx)
  const today = kstToday()
  const until = new Date(`${today}T00:00:00.000Z`)
  until.setUTCDate(until.getUTCDate() + withinDays)

  const rows = await prisma.asset.findMany({
    where: {
      warrantyUntil: { not: null, lte: until },
      opStatus: { not: 'DISPOSED' },
    },
    select: { id: true, assetNo: true, name: true, warrantyUntil: true },
    orderBy: { warrantyUntil: 'asc' },
    take: 500,
  })
  return rows.map((r) => {
    const on = dayOf(r.warrantyUntil)!
    return { assetId: r.id, assetNo: r.assetNo, name: r.name, on, days: daysBetween(today, on) }
  })
}
