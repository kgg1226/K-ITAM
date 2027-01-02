// 직무 분리 보완 검토(03-flows 26 "직무 분리 보완 검토 줄", 03-decisions 13-318 · 리뷰 R-270 — ISMS-P 2.2.2).
//
// 그 반기의 최고 관리자 전용 동작을 남은 기록에서 센다 — 정기 점검(core)의 창구다. 표는 여러 주인의 것이지만 core 는 읽을 수 있다
// (tests/arch/layer.test.ts "그 표의 주인과 core 뿐"). 쓰지 않는다.
//   폐기 — asset_event DISPOSE · 권한 변경 — permission_change(USER) · 퇴사 처리 · 파기 · 가져오기 취소 — change_log
//   자기 요청 처리 — account_request 를 처리한 계정의 사람 = 요청한 사람(승인 · 거절)
// 화면 · 저장 모두 받은 클라이언트로 읽는다 — 저장 때는 같은 트랜잭션에서 다시 센다(절대 규칙 6).

import type { Prisma } from '@prisma/client'
import { kstDayRange } from '@/core/domain/day'
import { halfDays, tallySegregation, type SegKind, type SegregationCounts } from '@/core/domain/segregation'
import { lockedUserIds } from '@/core/app/account/locked'

type Reader = Pick<Prisma.TransactionClient, 'assetEvent' | 'permissionChange' | 'changeLog' | 'accountRequest' | 'user' | 'loginLock'>

const CHANGE_KINDS: Readonly<Record<string, SegKind>> = { PERSON_LEFT: 'LEFT', PERSON_DISPOSE: 'PURGE', IMPORT_REVERT: 'IMPORT_REVERT' }

/** 지금 최고 관리자 — 로그인이 차단된 계정은 뺀다(13-467 · 리뷰 R-433). 계정 id 와 그 사람(person.id, 없으면 null). 계정 id 순 */
export async function superadminsIn(tx: Pick<Prisma.TransactionClient, 'user' | 'loginLock'>): Promise<{ id: string; personId: string | null }[]> {
  const locked = [...(await lockedUserIds(tx))]
  return tx.user.findMany({ where: { role: 'SUPERADMIN', id: { notIn: locked } }, select: { id: true, personId: true }, orderBy: { id: 'asc' } })
}

/** 그 반기(`YYYY-Hn`)를 센다. 반기 꼴이 아니면 던진다 — 부르는 쪽이 업무 주기로 만든 기간만 온다 */
export async function segregationCountsIn(tx: Reader, period: string): Promise<SegregationCounts> {
  const days = halfDays(period)
  if (!days) throw new Error(`직무 분리 보완 검토의 기간이 반기가 아니다: ${period}`)
  const at = kstDayRange(days.from, days.to)!
  const [disposals, permissions, changes, handled, admins] = await Promise.all([
    tx.assetEvent.findMany({ where: { type: 'DISPOSE', occurredAt: at }, select: { actorId: true } }),
    tx.permissionChange.findMany({ where: { source: 'USER', at }, select: { changedBy: true } }),
    tx.changeLog.findMany({ where: { type: { in: Object.keys(CHANGE_KINDS) }, at }, select: { type: true, actorId: true } }),
    selfHandledIn(tx, at),
    superadminsIn(tx),
  ])
  return tallySegregation(admins.length, [
    ...disposals.map((d) => ({ kind: 'DISPOSE' as const, actor: d.actorId })),
    ...permissions.map((p) => ({ kind: 'PERMISSION' as const, actor: p.changedBy })),
    ...changes.map((c) => ({ kind: CHANGE_KINDS[c.type]!, actor: c.actorId })),
    ...handled.map((h) => ({ kind: 'SELF_REQUEST' as const, actor: h.handledBy })),
  ])
}

/**
 * 그 기간에 처리(승인 · 거절)한 요청 가운데 처리한 계정의 사람 = 요청한 사람인 것 — 건수와 변경 이력 "보기 →"(13-356)가 같은 판정을 쓴다.
 * 사람이 없는 계정(시스템 운영자 등)은 자기 요청이 될 수 없다
 */
export async function selfHandledIn(
  tx: Pick<Prisma.TransactionClient, 'accountRequest' | 'user'>, at: { gte?: Date; lte?: Date },
): Promise<{ id: string; handledBy: string }[]> {
  const handled = await tx.accountRequest.findMany({
    where: { status: { in: ['DONE', 'REJECTED'] }, handledAt: at, handledBy: { not: null } },
    select: { id: true, personId: true, handledBy: true },
  })
  const handlers = [...new Set(handled.map((h) => h.handledBy!))]
  const personOf = new Map(
    handlers.length === 0 ? [] : (await tx.user.findMany({ where: { id: { in: handlers } }, select: { id: true, personId: true } })).map((u) => [u.id, u.personId]),
  )
  return handled.filter((h) => personOf.get(h.handledBy!) === h.personId).map((h) => ({ id: h.id, handledBy: h.handledBy! }))
}

/**
 * 검토자로 고를 수 있는 사람 — 재직 · 휴직 임직원(앱 계정이 없어도). 칸은 검색형 한 사람 칸(13-362, 후보는 `assignable` 범위와 같다)이라
 * 여기서는 주어진 id 가운데 고를 수 있는 사람만 이름 · 소속 · 상태로 돌려준다(미리 선택할 사람 · 저장 때 확인)
 */
export type ReviewerChoice = { id: string; name: string; org: string | null; status: 'ACTIVE' | 'ON_LEAVE' }

export async function reviewerChoicesIn(tx: Pick<Prisma.TransactionClient, 'person'>, ids: readonly string[]): Promise<ReviewerChoice[]> {
  if (ids.length === 0) return []
  const rows = await tx.person.findMany({
    where: { id: { in: [...ids] }, status: { in: ['ACTIVE', 'ON_LEAVE'] } },
    select: { id: true, name: true, status: true, org: { select: { name: true } } },
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
  })
  return rows.map((r) => ({ id: r.id, name: r.name, org: r.org?.name ?? null, status: r.status as ReviewerChoice['status'] }))
}
