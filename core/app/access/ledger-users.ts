// 원장 사용자 — 이 시스템의 로그인 계정(03-decisions 13-62 · 13-110, 03-flows 15 "즉시 내보내기" 원장 사용자, 리뷰 R-45).
// ISMS-P 2.5 계정 관리 증적. 권한 관리와 같은 자리라 **최고 관리자만** 읽는다(07-permissions "최고 관리자 전용").
// 계정 · 권한 그룹 · 로그인 막음 · 로그인 이력은 core 의 표다 — 모듈을 부르지 않는다(절대 규칙 4).
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canManagePermissions } from '@/core/domain/auth/policy'
import { NotFound } from '@/core/domain/errors'

/** 원장 사용자 한 줄. 이름 · 이메일은 원문이다 — 가림은 내보내기가 한다 */
export type LedgerUserRow = {
  email: string
  name: string
  /** 계정과 이어진 임직원의 직책(03-decisions 13-134 · 리뷰 R-54). 이어진 임직원이 없거나 직책이 없으면 null. 가림 대상이 아니다 */
  title: string | null
  superadmin: boolean
  /** 속한 권한 그룹 이름(가나다 순) */
  groups: string[]
  /** 로그인 막음(퇴사 처리 · 설치 때의 기본 계정) */
  locked: boolean
  /** 성공한 로그인의 마지막 시각. 한 번도 없으면 null */
  lastLoginAt: Date | null
  createdAt: Date
}

function requireSuperadmin(ctx: Ctx) {
  // 권한 관리를 볼 수 없는 사람에게는 있는지도 알리지 않는다(실제 권한 내보내기와 같다)
  if (!canManagePermissions(ctx)) throw new NotFound()
}

/** 원장 사용자 수 — 내보내기 화면의 "원장 사용자 n명" */
export async function countLedgerUsers(ctx: Ctx): Promise<number> {
  requireSuperadmin(ctx)
  return prisma.user.count()
}

/**
 * 원장 사용자 전부 — 최고 관리자가 먼저, 그다음 이름 순. `limit` 줄까지 읽는다(내보내기는 상한보다 한 줄 더 읽어 넘침을 안다).
 * 마지막 로그인은 `login_log` 의 성공 줄 가운데 가장 늦은 시각이다(세션 표는 만료 · 로그아웃으로 지워져 쓰지 않는다).
 */
export async function listLedgerUsersForExport(ctx: Ctx, limit: number): Promise<LedgerUserRow[]> {
  requireSuperadmin(ctx)
  const users = await prisma.user.findMany({
    select: { id: true, email: true, name: true, createdAt: true, personId: true },
    orderBy: [{ name: 'asc' }, { email: 'asc' }],
    take: limit,
  })
  const ids = users.map((u) => u.id)
  // 역할은 조회 조건으로만 고른다 — 역할 값을 코드에서 견주지 않는다(tests/arch/policy.test.ts, 실제 권한 내보내기와 같은 꼴)
  const personIds = [...new Set(users.flatMap((u) => (u.personId ? [u.personId] : [])))]
  const [supers, members, locks, last, titles] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids }, role: 'SUPERADMIN' }, select: { id: true } }),
    prisma.userPermGroup.findMany({ where: { userId: { in: ids } }, select: { userId: true, group: { select: { name: true } } } }),
    prisma.loginLock.findMany({ where: { userId: { in: ids } }, select: { userId: true } }),
    prisma.loginLog.groupBy({ by: ['userId'], where: { userId: { in: ids }, result: 'SUCCESS' }, _max: { at: true } }),
    // 직책만 읽는다 — 이름 · 이메일은 계정 표의 것을 쓴다
    prisma.person.findMany({ where: { id: { in: personIds } }, select: { id: true, title: true } }),
  ])
  const titleOf = new Map(titles.map((p) => [p.id, p.title]))
  const groupsOf = new Map<string, string[]>()
  for (const m of members) groupsOf.set(m.userId, [...(groupsOf.get(m.userId) ?? []), m.group.name])
  const superSet = new Set(supers.map((u) => u.id))
  const locked = new Set(locks.map((l) => l.userId))
  const lastOf = new Map(last.map((r) => [r.userId, r._max.at]))
  return users
    .map((u) => ({
      email: u.email, name: u.name, title: (u.personId ? titleOf.get(u.personId) : null) ?? null, superadmin: superSet.has(u.id),
      groups: (groupsOf.get(u.id) ?? []).sort((a, b) => a.localeCompare(b, 'ko')),
      locked: locked.has(u.id), lastLoginAt: lastOf.get(u.id) ?? null, createdAt: u.createdAt,
    }))
    .sort((a, b) => Number(b.superadmin) - Number(a.superadmin))
}
