// 로그인 계정 목록 — 이 시스템에 로그인하는 계정 전부(03-flows 22 "로그인 계정 목록"). 최고 관리자만.
// 권한을 하나도 받지 않은 계정도 포함한다 — 계정이 있는 사람에게 권한을 줄 수 있어야 한다.

import { prisma } from '@/core/infra/db'
import { roleCtx, type Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { sortLogins } from '@/core/domain/auth/login-list'
import { ACCOUNT_DELETED, isDisposedEmail } from '@/core/app/account/lock'
import { sameNameSubs, type PersonSubParts } from '@/core/app/person/same-name'
import type { ManagedItem } from '@/core/slots'
import { lockKindOf, managedByUser, peopleOf, requireAdmin, type LoginLockKind } from './admin'

/** 로그인 계정 목록의 한 줄(screens "최고 관리자 설정") */
export type LoginAccountDto = {
  userId: string
  name: string
  email: string
  /** 연결된 임직원이 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이름 아래에 표시한다 */
  sub?: PersonSubParts
  /** 로그인한 본인의 계정 */
  me: boolean
  superadmin: boolean
  groupIds: string[]
  /**
   * 권한 그룹 이름. 그룹 없이 개별 권한만 있으면 "개별 추가", 관리 책임자만 맡았으면 "{소프트웨어} 관리 책임자".
   * 최고 관리자는 해제한 뒤에 남는 권한이다 — 화면은 최고 관리자 태그만 표시하고 해제 창이 이 값을 안내한다
   */
  tags: string[]
  lock: LoginLockKind
  /** 임시 비밀번호를 아직 변경하지 않음 */
  mustChangePassword: boolean
  /** 마지막으로 로그인에 성공한 때(ISO). 없으면 null — "첫 로그인 전"(03-flows 32 "표시", 13-282 ③) */
  lastLoginAt: string | null
}

export type LoginAccountListDto = {
  rows: LoginAccountDto[]
  /** 권한 그룹 전부 — 필터 버튼과 이관 창의 선택지. 기본 제공 그룹이 먼저 */
  groups: { id: string; name: string }[]
}

/** 관리 책임자만 맡은 사람의 태그 — "{소프트웨어} 관리 책임자", 여럿이면 "외 n" */
const managerTag = (items: ManagedItem[]) =>
  `${items[0]!.label} 관리 책임자${items.length > 1 ? ` 외 ${items.length - 1}` : ''}`

/**
 * 로그인 계정 전부 — 본인, 최고 관리자, 차단되지 않은 계정, 이름 순. 삭제한 계정은 뺀다(13-425). 파기로 가린 계정은 로그인이 차단된 경우에만 뺀다
 * (차단이 풀린 채 남은 계정이 목록에서 사라지지 않게).
 */
export async function listLoginAccounts(ctx: Ctx): Promise<LoginAccountListDto> {
  requireAdmin(ctx)
  const [all, groups, members, own, locks, lastLogins, managed] = await Promise.all([
    prisma.user.findMany({ select: { id: true, name: true, email: true, role: true, personId: true, mustChangePassword: true } }),
    prisma.permGroup.findMany({ select: { id: true, name: true }, orderBy: [{ builtIn: 'desc' }, { name: 'asc' }] }),
    prisma.userPermGroup.findMany({ select: { userId: true, groupId: true } }),
    prisma.userPermGrant.findMany({ select: { userId: true }, distinct: ['userId'] }),
    prisma.loginLock.findMany({ select: { userId: true, reason: true } }),
    prisma.loginLog.groupBy({ by: ['userId'], where: { userId: { not: null }, result: 'SUCCESS' }, _max: { at: true } }),
    managedByUser(ctx),
  ])
  const lockOf = new Map(locks.map((l) => [l.userId, lockKindOf(l.reason)]))
  const deleted = new Set(locks.filter((l) => l.reason === ACCOUNT_DELETED).map((l) => l.userId))
  const users = all.filter((u) => !deleted.has(u.id) && !(lockOf.has(u.id) && isDisposedEmail(u.email)))
  const people = await peopleOf(prisma, users)
  // 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 연결된 임직원이 있는 계정만
  const subs = await sameNameSubs(ctx, users.map((u) => people.get(u.id)?.id))
  const lastOf = new Map(lastLogins.map((l) => [l.userId, l._max.at]))
  const ownSet = new Set(own.map((g) => g.userId))
  const groupsOf = new Map<string, Set<string>>()
  for (const m of members) groupsOf.set(m.userId, (groupsOf.get(m.userId) ?? new Set()).add(m.groupId))
  const rows = users.map<LoginAccountDto>((u) => {
    const mine = groups.filter((g) => groupsOf.get(u.id)?.has(g.id))
    const items = managed.get(u.id) ?? []
    const p = people.get(u.id)
    const sub = p ? subs.get(p.id) : undefined
    return {
      userId: u.id, name: u.name || u.email, email: u.email,
      ...(sub ? { sub } : {}),
      me: u.id === ctx.userId,
      superadmin: isSuperadmin(roleCtx(u.id, u.role)),
      groupIds: mine.map((g) => g.id),
      tags: mine.length > 0 ? mine.map((g) => g.name)
        : ownSet.has(u.id) ? ['개별 추가']
          : items.length > 0 ? [managerTag(items)] : [],
      lock: lockOf.get(u.id) ?? null,
      mustChangePassword: u.mustChangePassword,
      lastLoginAt: lastOf.get(u.id)?.toISOString() ?? null,
    }
  })
  return { rows: sortLogins(rows), groups }
}
