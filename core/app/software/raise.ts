// 소프트웨어의 내년 예상 인상률(관리자 값) 쓰기 — `cost` 가 관리 책임자의 입력을 받을 때 부른다(02-data-model `expectedRaisePct`,
// 03-decisions 13-221 · 리뷰 R-122). 소프트웨어 표는 account(층 1)의 것이고, 자동 값(갱신 기록 · 회사 평균 · 소비자물가)은 cost(층 2)의
// 계약에서 나온다 — 판정과 쓰기를 한 트랜잭션에 두려고 cost 가 이 창구를 거친다(rulebook 01-structure "층 규칙", 개별 구매가
// `core/app/asset/purchase.ts` 와 같은 길). 값 변경과 이력(`change_log` `SW_UPDATE`)이 한 경계다(절대 규칙 6). 권한 판정은 부르는 service 가 한다.
import { Prisma } from '@prisma/client'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, NotFound } from '@/core/domain/errors'
import { writeChangeLog } from '@/core/app/record/change-log'
import { common } from '@/core/locales/ko'

type Tx = Prisma.TransactionClient

/** 판정에 쓰는 소프트웨어 한 줄 — 맡은 사람과 지금 관리자 값 */
export type SoftwareRaiseRow = { id: string; name: string; version: number; managerId: string | null; expectedRaisePct: number | null }

export async function findSoftwareRaiseRow(db: Tx, id: string): Promise<SoftwareRaiseRow | null> {
  const r = await db.software.findUnique({
    where: { id },
    select: { id: true, name: true, version: true, managerId: true, expectedRaisePct: true },
  })
  return r && { ...r, expectedRaisePct: r.expectedRaisePct === null ? null : Number(r.expectedRaisePct.toString()) }
}

/**
 * 관리자 값을 쓴다. `pct` 는 부르는 쪽이 `parseRaise` 로 범위 · 자리수를 본 값(null 이면 비움 — 자동). 화면이 본 `version` 과 다르면 거부한다.
 * `mark` 는 이력의 `after` 에 함께 적는 관리 책임자 표시 · 경로(03-flows 21 "기록").
 */
export async function changeSoftwareRaiseIn(
  tx: Tx, ctx: Ctx, input: { id: string; version: number; pct: number | null; mark?: { byManager: true; path: string } },
): Promise<void> {
  const before = await tx.software.findUnique({ where: { id: input.id } })
  if (!before) throw new NotFound(input.id)
  const { count } = await tx.software.updateMany({
    where: { id: input.id, version: input.version },
    data: {
      expectedRaisePct: input.pct === null ? null : new Prisma.Decimal(input.pct.toFixed(1)),
      version: { increment: 1 },
    },
  })
  if (count === 0) throw new Conflict(common.stale)
  const after = await tx.software.findUnique({ where: { id: input.id } })
  await writeChangeLog(tx, ctx, {
    entity: 'software', entityId: input.id, type: 'SW_UPDATE',
    label: after!.name, action: 'UPDATE', before, after: { ...after, ...(input.mark ?? {}) },
  })
}
