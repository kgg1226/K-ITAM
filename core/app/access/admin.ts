// 최고 관리자 설정 — 사용자별 권한 · 권한 그룹 · 권한 변경 기록 · 실제 권한 내보내기 · 권한 부여(계정 만들기)
// (screens.md "최고 관리자 설정", 03-flows 22, 07-permissions "최고 관리자 전용"). 표는 core 의 것이다(02-data-model).
//
// **모든 변경은 같은 트랜잭션에서 `permission_change` 에 남는다**(절대 규칙 6). 사유는 비울 수 없다.
// 이름 · 이메일 · 비밀번호는 permission_change · change_log 에 적지 않는다 — 계정 id 와 그룹 이름만(절대 규칙 9 의 취지).

import { randomBytes, randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { hashPassword } from '@/lib/password'
import {
  AREAS, MAX_LEVEL, NO_PERMS, roleCtx, type Area, type Ctx, type Level, type Perms,
} from '@/core/domain/auth/ctx'
import {
  canManagePermissions, canSetIpRestriction, canSetSuperadmin, isSuperadmin,
} from '@/core/domain/auth/policy'
import { diffPerms, grantsFor, groupRows, levelCounts, levelsOf, type GrantMap } from '@/core/domain/auth/perm-change'
import { isAllowed } from '@/core/domain/ip/cidr'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { kstDayRange, kstStamp } from '@/core/domain/day'
import { toCsv } from '@/core/domain/csv/write'
import { writeChangeLog } from '@/core/app/record/change-log'
import { loginWordOf } from '@/core/app/account/lock'
import { sameNameSubs, type PersonSubParts } from '@/core/app/person/same-name'
import { AREA_LABEL, LEVEL_LABEL } from '@/core/locales/ko'
import { LINKABLE_STATUS, effectiveByUser, grantsOf, linkedUsersByPerson, permsOf } from './perms'
import { managedByOf, type ManagedItem } from '@/core/slots'
import { loadGuard } from './guard'
import { endAllForLockTx } from './multi-device'
import { isCompanyLoginOn } from './company'
import { permSnapshots, raisedUsers, reportPrivilegeRaised } from '@/core/app/notify/anomaly'

type Tx = Prisma.TransactionClient

export const REASON_MAX = 200
/** 임시 비밀번호 길이. base64url 로 16자 — 새로 정할 때의 최소 길이(15자, 13-306)보다 길다. 첫 로그인 때 바꾸게 한다. */
const TEMP_PASSWORD_BYTES = 12

function requireAdmin(ctx: Ctx) {
  // 최고 관리자 설정은 최고 관리자만 본다 — 그 밖에는 화면이 있다는 것도 드러내지 않는다(07-permissions).
  if (!canManagePermissions(ctx)) throw new NotFound()
}

function reasonOf(raw: string | null | undefined): string {
  const v = raw?.trim() ?? ''
  if (!v) throw new Invalid('변경 사유를 적어야 합니다.')
  if (v.length > REASON_MAX) throw new Invalid(`변경 사유는 ${REASON_MAX}자까지입니다.`)
  return v
}

/** 임시 비밀번호. 화면에 한 번만 보이고 저장하지 않는다(07-permissions "계정은 어디서 생기나"). */
const tempPassword = () => randomBytes(TEMP_PASSWORD_BYTES).toString('base64url')

// ── 읽기 ─────────────────────────────────────────────────

type Account = { id: string; name: string; email: string; role: string; personId: string | null }

/** 계정과 같은 이메일의 사람(재직 · 휴직) — `personId` 가 비었을 때만 이메일로 찾는다(03-flows 22). */
async function peopleOf(db: Tx | typeof prisma, users: Account[]) {
  const byId = users.filter((u) => u.personId).map((u) => u.personId!)
  const byEmail = users.filter((u) => !u.personId).map((u) => u.email.trim().toLowerCase())
  const rows = await db.person.findMany({
    where: {
      OR: [
        { id: { in: byId } },
        { email: { in: byEmail, mode: 'insensitive' }, status: { in: [...LINKABLE_STATUS] } },
      ],
    },
    select: { id: true, email: true, name: true, status: true, org: { select: { name: true } } },
  })
  const out = new Map<string, (typeof rows)[number]>()
  for (const u of users) {
    const p = u.personId
      ? rows.find((r) => r.id === u.personId)
      : rows.find((r) => r.email.toLowerCase() === u.email.trim().toLowerCase())
    if (p) out.set(u.id, p)
  }
  return out
}

/** 관리 권한이 있는 사람 목록의 한 줄(screens.md "사용자별 권한" 왼쪽). */
export type HolderRowDto = {
  userId: string
  name: string
  /** 소속 조직 — 사람과 이어지지 않은 계정은 비어 있다 */
  org: string | null
  /**
   * 이어진 임직원이 같은 이름일 때만 "조직 · 직책"(screens "사람 이름 옆 보조 글", 리뷰 R-57) — 화면은 이것이 있으면 조직(`org`) 자리에
   * 그린다(조직을 두 번 쓰지 않는다)
   */
  sub?: PersonSubParts
  superadmin: boolean
  /** 권한 그룹 이름. 그룹 없이 개별 권한만 있으면 "개별 추가" */
  tags: string[]
  /** 퇴사로 로그인이 막혔는가 — 권한은 그대로 두고 함께 보인다(05-questions U3-7) */
  locked: boolean
  /**
   * 마지막으로 로그인에 성공한 때(ISO). 아직 없으면 null — 화면은 "첫 로그인 전"(03-flows 32 "표시", 13-282 ③).
   * 권한 그룹을 미리 배정한 계정이 실제로 들어왔는지를 본다.
   */
  lastLoginAt: string | null
}

/**
 * 계정마다 그 사람이 관리 책임자로 맡은 객체(`managedBy` — 04-architecture). 사람과 이어진 계정만(03-flows 22).
 * 관리 권한이 있는 사람 목록과 실제 권한 내보내기의 근거가 쓴다(단계 U-5).
 */
async function managedByUser(ctx: Ctx): Promise<Map<string, ManagedItem[]>> {
  const linked = await linkedUsersByPerson(prisma)
  const byPerson = await managedByOf(ctx, [...linked.keys()])
  const out = new Map<string, ManagedItem[]>()
  for (const [pid, items] of byPerson) {
    if (items.length === 0) continue
    for (const uid of linked.get(pid) ?? []) out.set(uid, items)
  }
  return out
}

/** 관리 책임자만 맡은 사람의 꼬리표 — "{소프트웨어} 관리 책임자"(screens.md "사용자별 권한"), 여럿이면 "외 n" */
const managerTag = (items: ManagedItem[]) =>
  `${items[0]!.label} 관리 책임자${items.length > 1 ? ` 외 ${items.length - 1}` : ''}`

/**
 * 관리 권한이 있는 사람 — 최고 관리자, 권한 그룹 · 개별 권한이 하나라도 있는 계정, 그리고 관리 책임자만 맡은 계정
 * (2026-11-24 단계 U-5). 최고 관리자가 먼저, 그다음 이름 순.
 */
export async function listPermissionHolders(ctx: Ctx): Promise<HolderRowDto[]> {
  requireAdmin(ctx)
  const [supers, members, own, locks, managed] = await Promise.all([
    prisma.user.findMany({ where: { role: 'SUPERADMIN' }, select: { id: true } }),
    prisma.userPermGroup.findMany({ select: { userId: true, group: { select: { name: true } } } }),
    prisma.userPermGrant.findMany({ select: { userId: true }, distinct: ['userId'] }),
    prisma.loginLock.findMany({ select: { userId: true } }),
    managedByUser(ctx),
  ])
  const ids = [...new Set([
    ...supers.map((u) => u.id), ...members.map((m) => m.userId), ...own.map((g) => g.userId), ...managed.keys(),
  ])]
  // 마지막 로그인 — 성공한 로그인 이력의 가장 최근 시각(13-282 ③)
  const lastLogins = await prisma.loginLog.groupBy({
    by: ['userId'], where: { userId: { in: ids }, result: 'SUCCESS' }, _max: { at: true },
  })
  const lastAt = new Map(lastLogins.map((l) => [l.userId, l._max.at]))
  const users = await prisma.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, name: true, email: true, role: true, personId: true },
  })
  const people = await peopleOf(prisma, users)
  // 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이어진 임직원이 있는 계정만
  const subs = await sameNameSubs(ctx, users.map((u) => people.get(u.id)?.id))
  const locked = new Set(locks.map((l) => l.userId))
  const ownSet = new Set(own.map((g) => g.userId))
  return users
    .map((u) => {
      const superadmin = isSuperadmin(roleCtx(u.id, u.role))
      const groups = members.filter((m) => m.userId === u.id).map((m) => m.group.name).sort((a, b) => a.localeCompare(b, 'ko'))
      const mine = managed.get(u.id) ?? []
      const tags = superadmin
        ? []
        : [
            ...groups,
            ...(ownSet.has(u.id) && groups.length === 0 ? ['개별 추가'] : []),
            ...(groups.length === 0 && !ownSet.has(u.id) && mine.length > 0 ? [managerTag(mine)] : []),
          ]
      const pid = people.get(u.id)?.id
      return {
        userId: u.id, name: u.name || u.email, org: people.get(u.id)?.org?.name ?? null,
        ...(pid && subs.has(pid) ? { sub: subs.get(pid)! } : {}),
        superadmin, tags, locked: locked.has(u.id),
        lastLoginAt: lastAt.get(u.id)?.toISOString() ?? null,
      }
    })
    .sort((a, b) => Number(b.superadmin) - Number(a.superadmin) || a.name.localeCompare(b.name, 'ko'))
}

/** 항목별 권한 표의 한 줄(시안 SuperAdminUsers "항목별 권한"). */
export type AreaRowDto = {
  area: Area
  /** 실제 권한 */
  level: Level
  /** 그 항목의 최고 단계 — 넘는 단계는 화면이 줄을 그어 고를 수 없게 한다 */
  max: Level
  /** 그룹에서 받은 단계 — 이보다 낮게 고를 수 없다(개인별로 낮출 수 없다) */
  fromGroups: Level
  /** 그 단계를 준 곳 — 그룹 이름들, "개별 추가" */
  sources: string[]
}

export type UserPermDto = {
  userId: string
  /** 이어진 임직원 — 관리 책임자 칸(`managedBy`)을 사람으로 찾는다. 없으면 null */
  personId: string | null
  name: string
  email: string
  org: string | null
  /** 이어진 임직원이 같은 이름일 때만 "조직 · 직책" — 편집 머리가 조직 자리에 그린다(리뷰 R-57) */
  sub?: PersonSubParts
  superadmin: boolean
  locked: boolean
  /** 임시 비밀번호로 만든 뒤 아직 바꾸지 않았는가 */
  mustChangePassword: boolean
  /**
   * 임시 비밀번호를 다시 발급할 수 있는가 — 회사 계정이 켜진 설치처는 일반 사용자에게 발급하지 않는다(13-282 ③). 최고 관리자는
   * 이 화면이 아니라 서버 명령으로 받는다(03-flows 19)
   */
  canReissue: boolean
  ipRestricted: boolean
  /** 켜면 다음 로그인부터 막히는가 — IP 제한이 켜져 있고 최근 로그인 IP 가 목록 밖이다(03-flows 2 "2026-11-24 더함") */
  ipWarning: boolean
  groups: { id: string; name: string }[]
  /** 넣을 수 있는 그룹 전부와 그 단계 — 화면이 그룹을 넣고 뺄 때 실제 권한을 다시 계산한다 */
  allGroups: { id: string; name: string; levels: Perms }[]
  /** 개별 추가 권한(없는 항목은 0) */
  own: Perms
  areas: AreaRowDto[]
  counts: { delete: number; edit: number; read: number; none: number }
}

async function groupLevelsOf(db: Tx | typeof prisma, groupIds: string[]): Promise<{ perms: Perms; by: Map<Area, string[]> }> {
  const groups = await db.permGroup.findMany({
    where: { id: { in: groupIds } },
    select: { name: true, grants: { select: { area: true, level: true } } },
  })
  const perms: Record<Area, Level> = { ...NO_PERMS }
  const by = new Map<Area, string[]>()
  for (const g of groups) {
    for (const x of g.grants) {
      const a = x.area as Area
      if (!AREAS.includes(a)) continue
      if (x.level > perms[a]) perms[a] = Math.min(x.level, MAX_LEVEL[a]) as Level
    }
  }
  for (const g of groups) {
    for (const x of g.grants) {
      const a = x.area as Area
      if (AREAS.includes(a) && x.level === perms[a]) by.set(a, [...(by.get(a) ?? []), g.name])
    }
  }
  return { perms, by }
}

/** 한 사람의 권한(screens.md "사용자별 권한" 오른쪽). */
export async function getUserPermissions(ctx: Ctx, userId: string): Promise<UserPermDto> {
  requireAdmin(ctx)
  const u = await prisma.user.findUnique({
    where: { id: userId },
    select: { id: true, name: true, email: true, role: true, personId: true, mustChangePassword: true },
  })
  if (!u) throw new NotFound()
  const [memberOf, own, allGroups, listed, lock, people, target] = await Promise.all([
    prisma.userPermGroup.findMany({ where: { userId }, select: { group: { select: { id: true, name: true } } } }),
    prisma.userPermGrant.findMany({ where: { userId }, select: { area: true, level: true } }),
    prisma.permGroup.findMany({ select: { id: true, name: true, grants: { select: { area: true, level: true } } }, orderBy: { name: 'asc' } }),
    prisma.ipRestrictedUser.count({ where: { userId } }),
    prisma.loginLock.count({ where: { userId } }),
    peopleOf(prisma, [u]),
    permsOf(prisma, [userId]),
  ])
  const superadmin = isSuperadmin(target.get(userId)!)
  const personId = people.get(u.id)?.id ?? null
  // 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 이어진 임직원이 있을 때만
  const sub = (await sameNameSubs(ctx, [personId])).get(personId ?? '')
  const groups = memberOf.map((m) => m.group).sort((a, b) => a.name.localeCompare(b.name, 'ko'))
  const fromGroups = await groupLevelsOf(prisma, groups.map((g) => g.id))
  const ownLevels = levelsOf(own)
  const effective = superadmin ? MAX_LEVEL : target.get(userId)!.perms
  const areas = AREAS.map<AreaRowDto>((a) => ({
    area: a,
    level: effective[a],
    max: MAX_LEVEL[a],
    fromGroups: fromGroups.perms[a],
    sources: superadmin
      ? []
      : [
          ...(fromGroups.perms[a] > 0 && fromGroups.perms[a] >= ownLevels[a] ? fromGroups.by.get(a) ?? [] : []),
          ...(ownLevels[a] > fromGroups.perms[a] ? ['개별 추가'] : []),
        ],
  }))
  return {
    userId: u.id, personId, name: u.name || u.email, email: u.email, org: people.get(u.id)?.org?.name ?? null,
    ...(sub ? { sub } : {}),
    superadmin, locked: lock > 0, mustChangePassword: u.mustChangePassword,
    canReissue: !superadmin && !isCompanyLoginOn(),
    ipRestricted: listed > 0,
    ipWarning: !superadmin && listed === 0 && (await lastLoginOutside(userId)),
    groups,
    allGroups: allGroups.map((g) => ({ id: g.id, name: g.name, levels: levelsOf(g.grants) })),
    own: ownLevels,
    areas, counts: levelCounts(effective),
  }
}

/** IP 제한이 켜져 있고, 그 사람의 최근 성공 로그인 IP 가 허용 목록 밖인가. */
async function lastLoginOutside(userId: string): Promise<boolean> {
  const g = await loadGuard()
  if (!g.enabled) return false
  const last = await prisma.loginLog.findFirst({
    where: { userId, result: 'SUCCESS' }, orderBy: { at: 'desc' }, select: { ip: true },
  })
  return last ? !isAllowed(last.ip, g.cidrs) : false
}

// ── 사용자별 권한 저장 ─────────────────────────────────────

export type SaveUserInput = {
  userId: string
  /** 소속 그룹 전부 */
  groupIds: string[]
  /** 화면이 고른 실제 권한. 그룹보다 높은 칸만 개별 추가로 저장한다 */
  levels: Partial<Record<Area, number>>
  ipRestricted: boolean
  superadmin: boolean
  reason: string
  /** 켜면 다음 로그인부터 막힌다는 경고를 보고 저장했는가 */
  confirmIpOutside?: boolean
}

/**
 * 사용자별 권한을 한 번에 저장한다 — 그룹 소속 · 개별 추가 · IP 제한 대상 · 최고 관리자 지정. 바뀐 종류마다
 * `permission_change` 한 줄씩, 전부 한 트랜잭션이다(03-flows 22). 바뀐 것이 없으면 저장하지 않는다.
 * 그룹 · 개별 권한 · 공개 범위는 다음 요청부터 적용되고, **최고 관리자 지정 · 해제만 대상의 세션을 끊는다**.
 */
export async function saveUserPermissions(ctx: Ctx, input: SaveUserInput): Promise<void> {
  requireAdmin(ctx)
  const reason = reasonOf(input.reason)
  const groupIds = [...new Set(input.groupIds)]
  const raised = await prisma.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: input.userId }, select: { id: true, role: true, personId: true, email: true } })
    if (!u) throw new NotFound()
    // 권한 상승 알림(13-311) — 저장 전후의 실제 권한을 맞댄다. 어느 칸으로 올랐든 같은 판정이다
    const before = await permSnapshots(tx, [u.id])
    const wasSuper = isSuperadmin(roleCtx(u.id, u.role))
    let changed = false

    if (input.superadmin !== wasSuper) {
      if (!canSetSuperadmin(ctx)) throw new Forbidden()
      await setSuperadminTx(tx, ctx, u, input.superadmin, reason)
      changed = true
    }

    // 최고 관리자는 모든 항목을 갖고 IP 제한도 늘 걸린다 — 그룹 · 개별 · 대상 칸은 손대지 않고 그대로 둔다
    if (!input.superadmin) {
      changed = (await saveGroupsTx(tx, ctx, u.id, groupIds, reason)) || changed
      changed = (await saveGrantsTx(tx, ctx, u.id, groupIds, input.levels, reason)) || changed
      changed = (await saveIpRestrictTx(tx, ctx, u.id, input.ipRestricted, reason, input.confirmIpOutside === true)) || changed
    }
    if (!changed) throw new Invalid('변경된 것이 없습니다.')
    return raisedUsers(before, await permSnapshots(tx, [u.id]))
  })
  // 커밋 뒤 — 알림이 실패해도 저장은 되돌아가지 않는다
  await reportPrivilegeRaised(ctx, raised, reason)
}

async function saveGroupsTx(tx: Tx, ctx: Ctx, userId: string, groupIds: string[], reason: string): Promise<boolean> {
  const found = await tx.permGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true } })
  if (found.length !== groupIds.length) throw new Invalid('없는 권한 그룹이 들어 있습니다.')
  const before = await tx.userPermGroup.findMany({ where: { userId }, select: { groupId: true, group: { select: { name: true } } } })
  const had = new Set(before.map((b) => b.groupId))
  const want = new Set(groupIds)
  const added = groupIds.filter((id) => !had.has(id))
  const removed = [...had].filter((id) => !want.has(id))
  if (added.length === 0 && removed.length === 0) return false
  if (removed.length) await tx.userPermGroup.deleteMany({ where: { userId, groupId: { in: removed } } })
  if (added.length) await tx.userPermGroup.createMany({ data: added.map((groupId) => ({ userId, groupId, assignedBy: ctx.userId })) })
  const names = (rows: { name: string }[]) => rows.map((r) => r.name).sort((a, b) => a.localeCompare(b, 'ko'))
  await tx.permissionChange.create({
    data: {
      kind: 'GROUP_MEMBER', targetUserId: userId, reason, changedBy: ctx.userId,
      before: { groups: names(before.map((b) => b.group)) },
      after: { groups: names(found) },
    },
  })
  return true
}

async function saveGrantsTx(
  tx: Tx, ctx: Ctx, userId: string, groupIds: string[], levels: Partial<Record<Area, number>>, reason: string,
): Promise<boolean> {
  const fromGroups = (await groupLevelsOf(tx, groupIds)).perms
  const { grants, lowered, overMax } = grantsFor(levels, fromGroups)
  if (overMax.length) throw new Invalid(`선택할 수 없는 단계입니다 — ${overMax.map((a) => AREA_LABEL[a]).join(', ')}.`)
  if (lowered.length) {
    throw new Invalid(
      `그룹에서 받은 권한은 개인별로 낮출 수 없습니다 — ${lowered.map((a) => AREA_LABEL[a]).join(', ')}. 낮추려면 그룹을 변경하십시오.`,
    )
  }
  const before = await tx.userPermGrant.findMany({ where: { userId }, select: { area: true, level: true } })
  const beforeMap = Object.fromEntries(before.map((b) => [b.area, b.level])) as GrantMap
  const same = AREAS.every((a) => (beforeMap[a] ?? 0) === (grants[a] ?? 0))
  if (same) return false
  await tx.userPermGrant.deleteMany({ where: { userId } })
  const rows = AREAS.filter((a) => grants[a]).map((area) => ({ userId, area, level: grants[area]!, grantedBy: ctx.userId }))
  if (rows.length) await tx.userPermGrant.createMany({ data: rows })
  await tx.permissionChange.create({
    data: { kind: 'USER_GRANT', targetUserId: userId, reason, changedBy: ctx.userId, before: { grants: beforeMap }, after: { grants } },
  })
  return true
}

async function saveIpRestrictTx(
  tx: Tx, ctx: Ctx, userId: string, on: boolean, reason: string, confirmed: boolean,
): Promise<boolean> {
  const listed = (await tx.ipRestrictedUser.count({ where: { userId } })) > 0
  if (listed === on) return false
  if (!canSetIpRestriction(ctx)) throw new Forbidden()
  if (on) {
    // 다음 로그인부터 막히는 사람을 넣을 때는 한 번 더 확인받는다(03-flows 2 "2026-11-24 더함")
    if (!confirmed && (await lastLoginOutside(userId))) {
      throw new Conflict('이 사람의 최근 로그인 IP 가 허용 목록 밖입니다. 대상으로 넣으면 다음 로그인부터 막힙니다. 확인한 뒤 다시 저장하십시오.')
    }
    await tx.ipRestrictedUser.create({ data: { userId, addedBy: ctx.userId } })
  } else {
    await tx.ipRestrictedUser.delete({ where: { userId } })
  }
  await tx.permissionChange.create({
    data: { kind: 'IP_RESTRICT', targetUserId: userId, reason, changedBy: ctx.userId, before: { restricted: listed }, after: { restricted: on } },
  })
  return true
}

/**
 * 최고 관리자 지정 · 해제(03-decisions 8-2, 03-flows 22). `user.role` · `permission_change`(`SUPERADMIN`) 가 한 트랜잭션이고
 * 대상의 세션을 끊는다. **사람과 이어진 계정만 지정한다** — "사람의 최고 관리자" 가 생기면 같은 트랜잭션에서 설치 때의
 * 기본 계정(사람과 이어지지 않은 최고 관리자)의 로그인을 막는다(개인별 계정, ISMS-P 2.5.1).
 * 마지막 한 명(기본 계정 제외)은 해제할 수 없다.
 */
async function setSuperadminTx(
  tx: Tx, ctx: Ctx, u: { id: string; role: string; personId: string | null; email: string }, on: boolean, reason: string,
): Promise<void> {
  const locked = (await tx.loginLock.findMany({ select: { userId: true } })).map((l) => l.userId)
  if (on) {
    if (locked.includes(u.id)) throw new Conflict('로그인이 막힌 계정은 최고 관리자로 지정할 수 없습니다.')
    const person = u.personId
      ? await tx.person.findUnique({ where: { id: u.personId }, select: { id: true } })
      : await tx.person.findFirst({
          where: { email: { equals: u.email.trim(), mode: 'insensitive' }, status: { in: [...LINKABLE_STATUS] } },
          select: { id: true },
        })
    if (!person) throw new Conflict('임직원과 연결된 계정만 최고 관리자로 지정할 수 있습니다. 먼저 "권한 부여" 로 임직원의 계정을 만드십시오.')
    await tx.user.update({ where: { id: u.id }, data: { role: 'SUPERADMIN', personId: person.id } })
  } else {
    const humans = await tx.user.count({
      where: { role: 'SUPERADMIN', id: { notIn: [u.id, ...locked] }, personId: { not: null } },
    })
    if (humans === 0) throw new Conflict('마지막 최고 관리자는 해제할 수 없습니다. 다른 사람을 먼저 최고 관리자로 지정하십시오.')
    await tx.user.update({ where: { id: u.id }, data: { role: 'USER' } })
  }
  const ended = await tx.session.deleteMany({ where: { userId: u.id } })
  await tx.permissionChange.create({
    data: {
      kind: 'SUPERADMIN', targetUserId: u.id, reason, changedBy: ctx.userId,
      before: { role: on ? 'USER' : 'SUPERADMIN' }, after: { role: on ? 'SUPERADMIN' : 'USER', sessionsEnded: ended.count },
    },
  })
  if (on) await lockDefaultAccountsTx(tx, ctx, [u.id, ...locked])
}

/** 사람의 최고 관리자가 생겼으니 설치 때의 기본 계정을 막는다 — `login_lock`(DEFAULT_ACCOUNT) · 세션 끊기 · 이력. */
async function lockDefaultAccountsTx(tx: Tx, ctx: Ctx, skip: string[]): Promise<void> {
  const defaults = await tx.user.findMany({
    where: { role: 'SUPERADMIN', personId: null, id: { notIn: skip } },
    select: { id: true },
  })
  for (const d of defaults) {
    await tx.loginLock.create({ data: { userId: d.id, reason: 'DEFAULT_ACCOUNT', lockedBy: ctx.userId } })
    const ended = await endAllForLockTx(tx, ctx, d.id)
    await writeChangeLog(tx, ctx, {
      entity: 'user', entityId: d.id, type: 'LOGIN_LOCK',
      label: `로그인 막음 — 기본 계정(${await loginWordOf(tx, d.id)})`,
      action: 'UPDATE', before: null, after: { reason: 'DEFAULT_ACCOUNT', sessionsEnded: ended.sessionsEnded, devicesRevoked: ended.devicesRevoked },
    })
  }
}

// ── 권한 부여 — 로그인 계정 만들기 · 임시 비밀번호 다시 발급 ──────────────

/**
 * 검색형 사람 선택 칸의 후보 한 줄(03-decisions 13-362 · 13-367) — 화면 조각 `PersonPick` 이 받는 모양과 같다.
 * `blocked` 는 후보에 보이되 선택할 수 없는 줄(로그인 계정 발급 칸의 "계정 있음", 13-367 ①).
 */
export type AccountPickDto = {
  id: string; name: string; orgName: string | null; status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT'; blocked?: boolean
}
export type AccountPickListDto = { rows: AccountPickDto[]; all: boolean }

/** 후보 최대 수 — 대상이 이 수 이하면 입력 전에도 전원(13-362 ⑤) */
const PICK_LIMIT = 20
const PICK_ORDER: Prisma.PersonOrderByWithRelationInput[] = [{ status: 'asc' }, { name: 'asc' }, { id: 'asc' }]

/**
 * "권한 부여" 의 임직원 후보(03-flows 22, 13-367 ①) — 재직 · 휴직(05-questions U3-5). 이 칸만 예외로 둘째 줄에 "조직 · 이메일" 을 싣고
 * 이름 · 조직 이름 · 이메일의 일부로 찾는다(발급은 그 이메일로 계정을 찾거나 만들므로 같은 이름을 이메일로 가린다).
 * 이미 로그인 계정이 있는 사람은 `blocked` — 후보에 남되 선택할 수 없다. 최대 20명, 검색어가 없으면 20명 이하일 때만 전원.
 */
export async function listGrantPick(ctx: Ctx, q: string | null): Promise<AccountPickListDto> {
  requireAdmin(ctx)
  const base: Prisma.PersonWhereInput = { status: { in: [...LINKABLE_STATUS] } }
  const term = q?.trim() ?? ''
  const ci = { contains: term, mode: 'insensitive' as const }
  const where = term ? { AND: [base, { OR: [{ name: ci }, { org: { name: ci } }, { email: ci }] }] } : base
  const people = await prisma.person.findMany({
    where, select: { id: true, name: true, email: true, status: true, org: { select: { name: true } } },
    orderBy: PICK_ORDER, take: PICK_LIMIT + 1,
  })
  if (!term && people.length > PICK_LIMIT) return { rows: [], all: false }
  const shown = people.slice(0, PICK_LIMIT)
  const users = await prisma.user.findMany({
    where: { OR: [{ personId: { in: shown.map((p) => p.id) } }, { email: { in: shown.map((p) => p.email.toLowerCase()), mode: 'insensitive' } }] },
    select: { personId: true, email: true },
  })
  return {
    rows: shown.map((p) => ({
      id: p.id, name: p.name, orgName: [p.org?.name, p.email].filter(Boolean).join(' · '),
      status: p.status as AccountPickDto['status'],
      blocked: users.some((u) => u.personId === p.id || u.email.toLowerCase() === p.email.toLowerCase()),
    })),
    all: !term,
  }
}

/**
 * 권한 부여(03-flows 22). 그 임직원의 로그인 계정이 없으면 **임시 비밀번호로 만든다**(`mustChangePassword`) —
 * 계정 · 비밀번호 · 이력(`USER_CREATE`)이 한 트랜잭션이다(05-questions U3-3). 있으면 사람과 잇기만 한다.
 * 임시 비밀번호는 돌려주기만 하고 저장하지 않는다 — 화면에 한 번만 보인다.
 *
 * 회사 계정이 켜진 설치처(03-flows 32, 13-282 ③)는 **비밀번호 없이** 계정만 만든다 — 권한 그룹을 미리 배정해 두면 그 사람이
 * 회사 계정으로 처음 로그인할 때 이 계정에 이어진다. 임시 비밀번호는 만들지 않는다(`companyLogin: true`).
 */
export async function grantAccount(
  ctx: Ctx,
  input: { personId: string },
): Promise<{ userId: string; tempPassword: string | null; companyLogin: boolean }> {
  requireAdmin(ctx)
  const companyLogin = isCompanyLoginOn()
  const password = companyLogin ? null : tempPassword()
  const hash = password ? await hashPassword(password) : null
  return prisma.$transaction(async (tx) => {
    const p = await tx.person.findUnique({ where: { id: input.personId }, select: { id: true, name: true, email: true, status: true } })
    if (!p) throw new NotFound()
    if (!(LINKABLE_STATUS as readonly string[]).includes(p.status)) throw new Conflict('퇴사한 임직원에게는 권한을 줄 수 없습니다.')
    const email = p.email.trim().toLowerCase()
    const existing = await tx.user.findFirst({ where: { email: { equals: email, mode: 'insensitive' } }, select: { id: true, personId: true } })
    if (existing) {
      // 그 계정이 이미 **다른 임직원**에 이어져 있으면 옮기지 않는다 — 옮기면 그 계정의 비밀번호 · 권한 그룹을 쓰는 사람이 이 임직원으로
      // 행세하게 된다(이메일을 바꾼 뒤 다른 임직원이 그 주소를 받은 경우). 이어진 사람이 지워졌으면 잇는다(리뷰 408 · 13-367 ①)
      if (existing.personId && existing.personId !== p.id
        && await tx.person.findUnique({ where: { id: existing.personId }, select: { id: true } })) {
        throw new Conflict('이 이메일의 로그인 계정은 다른 임직원에 연결되어 있습니다.')
      }
      if (existing.personId !== p.id) await tx.user.update({ where: { id: existing.id }, data: { personId: p.id } })
      return { userId: existing.id, tempPassword: null, companyLogin }
    }
    const userId = randomUUID()
    await tx.user.create({
      data: { id: userId, name: p.name, email, emailVerified: false, role: 'USER', mustChangePassword: hash !== null, personId: p.id },
    })
    if (hash) {
      await tx.account.create({
        data: { id: randomUUID(), accountId: userId, providerId: 'credential', userId, password: hash },
      })
    }
    // 대상 글은 그 사람 이름(13-159 ④). 이메일 · 비밀번호는 적지 않는다
    await writeChangeLog(tx, ctx, {
      entity: 'user', entityId: userId, type: 'USER_CREATE',
      label: `계정 만듦 — 권한 부여(${p.name})`,
      action: 'CREATE', before: null,
      after: companyLogin ? { personId: p.id, companyLogin: true } : { personId: p.id, mustChangePassword: true },
    })
    return { userId, tempPassword: password, companyLogin }
  })
}

/**
 * 임시 비밀번호 다시 발급 — 최고 관리자만(05-questions U3-3). 그 사람의 세션을 끊고 다음 로그인 때 바꾸게 한다.
 * 자기 계정은 "비밀번호 변경" 을 쓴다. 이력(`USER_PASSWORD_REISSUE`)과 한 트랜잭션이다.
 */
export async function reissuePassword(ctx: Ctx, input: { userId: string }): Promise<{ tempPassword: string }> {
  requireAdmin(ctx)
  if (input.userId === ctx.userId) throw new Invalid('자기 계정은 "비밀번호 변경" 에서 변경하십시오.')
  const password = tempPassword()
  const companyLogin = isCompanyLoginOn()
  const hash = await hashPassword(password)
  await prisma.$transaction(async (tx) => {
    const u = await tx.user.findUnique({ where: { id: input.userId }, select: { id: true, role: true } })
    if (!u) throw new NotFound()
    if ((await tx.loginLock.count({ where: { userId: u.id } })) > 0) throw new Conflict('로그인이 막힌 계정입니다.')
    // 회사 계정이 켜진 설치처 — 비밀번호 로그인은 비상용 최고 관리자만이라 일반 사용자에게 임시 비밀번호를 주지 않는다(13-282 ③)
    if (companyLogin && u.role !== 'SUPERADMIN') throw new Conflict('회사 계정으로 로그인하는 계정입니다. 임시 비밀번호를 발급하지 않습니다.')
    const acc = await tx.account.findFirst({ where: { userId: u.id, providerId: 'credential' }, select: { id: true } })
    if (acc) await tx.account.update({ where: { id: acc.id }, data: { password: hash } })
    else await tx.account.create({ data: { id: randomUUID(), accountId: u.id, providerId: 'credential', userId: u.id, password: hash } })
    await tx.user.update({ where: { id: u.id }, data: { mustChangePassword: true } })
    const ended = await tx.session.deleteMany({ where: { userId: u.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'user', entityId: u.id, type: 'USER_PASSWORD_REISSUE',
      label: `임시 비밀번호 다시 발급(${await loginWordOf(tx, u.id)})`,
      action: 'UPDATE', before: null, after: { mustChangePassword: true, sessionsEnded: ended.count },
    })
  })
  return { tempPassword: password }
}

// ── 권한 그룹 ───────────────────────────────────────────

export type GroupRowDto = { id: string; name: string; builtIn: boolean; members: number; readOnly: boolean }

/** 그룹 목록(screens.md "권한 그룹" 왼쪽). 조회 단계만 주는 그룹은 "조회 전용" 으로 보인다. */
export async function listGroups(ctx: Ctx): Promise<GroupRowDto[]> {
  requireAdmin(ctx)
  const rows = await prisma.permGroup.findMany({
    select: { id: true, name: true, builtIn: true, _count: { select: { members: true } }, grants: { select: { level: true } } },
    orderBy: [{ builtIn: 'desc' }, { name: 'asc' }],
  })
  return rows.map((g) => ({
    id: g.id, name: g.name, builtIn: g.builtIn, members: g._count.members,
    readOnly: g.grants.length > 0 && g.grants.every((x) => x.level === 1),
  }))
}

export type GroupDto = {
  id: string
  name: string
  description: string | null
  builtIn: boolean
  version: number
  levels: Perms
  members: { userId: string; name: string }[]
}

export async function getGroup(ctx: Ctx, id: string): Promise<GroupDto> {
  requireAdmin(ctx)
  const g = await prisma.permGroup.findUnique({
    where: { id },
    select: {
      id: true, name: true, description: true, builtIn: true, version: true,
      grants: { select: { area: true, level: true } }, members: { select: { userId: true } },
    },
  })
  if (!g) throw new NotFound()
  const users = await prisma.user.findMany({ where: { id: { in: g.members.map((m) => m.userId) } }, select: { id: true, name: true, email: true } })
  return {
    id: g.id, name: g.name, description: g.description, builtIn: g.builtIn, version: g.version,
    levels: levelsOf(g.grants),
    members: users.map((u) => ({ userId: u.id, name: u.name || u.email })).sort((a, b) => a.name.localeCompare(b.name, 'ko')),
  }
}

/** 저장 전 확인의 한 줄 — 소속 인원마다 바뀌는 항목(03-flows 22). 실제 권한이 그대로면 `after` 가 `before` 와 같다("변경 없음"). */
export type GroupImpactDto = { userId: string; name: string; area: Area; before: Level; after: Level; via: string | null }

/**
 * 그룹 구성을 바꾸면 소속 인원마다 무엇이 바뀌는지(03-flows 22 "그룹 구성 변경"). 그룹이 주는 단계가 바뀌는 항목마다,
 * 소속 인원의 실제 권한 전 → 후를 보인다. 이미 다른 그룹이나 개별 권한으로 같은 단계를 가진 사람은 "변경 없음" 이다.
 */
export async function previewGroupChange(
  ctx: Ctx, input: { id: string | null; levels: Partial<Record<Area, number>>; memberIds: string[] },
): Promise<GroupImpactDto[]> {
  requireAdmin(ctx)
  return impactOf(prisma, input.id, input.levels, input.memberIds)
}

async function impactOf(
  db: Tx | typeof prisma, groupId: string | null, levels: Partial<Record<Area, number>>, memberIds: string[],
): Promise<GroupImpactDto[]> {
  const { rows, overMax } = groupRows(levels)
  if (overMax.length) throw new Invalid(`선택할 수 없는 단계입니다 — ${overMax.map((a) => AREA_LABEL[a]).join(', ')}.`)
  const current = groupId ? await db.permGroup.findUnique({ where: { id: groupId }, select: { members: { select: { userId: true } } } }) : null
  const ids = [...new Set([...(current?.members.map((m) => m.userId) ?? []), ...memberIds])]
  if (ids.length === 0) return []
  const grants = await grantsOf(db, ids)
  const before = effectiveByUser(ids, grants)
  const withoutThis = grants.filter((g) => g.groupId !== groupId)
  const added = memberIds.flatMap((userId) => rows.map((r) => ({ userId, area: r.area, level: r.level, groupId })))
  const after = effectiveByUser(ids, [...withoutThis, ...added])
  const users = await db.user.findMany({ where: { id: { in: ids } }, select: { id: true, name: true, email: true, role: true } })
  const out: GroupImpactDto[] = []
  for (const u of users) {
    if (isSuperadmin(roleCtx(u.id, u.role))) continue
    const b = before.get(u.id)!
    const a = after.get(u.id)!
    const own = grants.filter((g) => g.userId === u.id && g.groupId === null)
    for (const d of diffPerms(b, a)) out.push({ userId: u.id, name: u.name || u.email, ...d, via: null })
    // 그룹 단계는 바뀌었지만 실제 권한은 그대로인 사람 — 개별 권한이 덮고 있다("변경 없음")
    for (const r of rows) {
      if (a[r.area] === b[r.area] && own.some((g) => g.area === r.area && g.level >= r.level) && memberIds.includes(u.id)) {
        if (!out.some((x) => x.userId === u.id && x.area === r.area)) {
          out.push({ userId: u.id, name: u.name || u.email, area: r.area, before: b[r.area], after: a[r.area], via: '개별 추가' })
        }
      }
    }
  }
  return out.sort((x, y) => x.name.localeCompare(y.name, 'ko') || AREAS.indexOf(x.area) - AREAS.indexOf(y.area))
}

export type SaveGroupInput = {
  id: string | null
  version?: number
  name: string
  description?: string | null
  levels: Partial<Record<Area, number>>
  memberIds: string[]
  reason: string
}

/**
 * 그룹을 만들거나 고친다 — 이름 · 설명 · 항목별 단계 · 소속 인원. 구성이 바뀌면 `GROUP_GRANT` 한 줄(실제 권한이 바뀐
 * 사람을 `after.affected` 에), 소속이 바뀌면 `GROUP_MEMBER` 한 줄. 한 트랜잭션이다(02-data-model).
 */
export async function saveGroup(ctx: Ctx, input: SaveGroupInput): Promise<{ id: string }> {
  requireAdmin(ctx)
  const reason = reasonOf(input.reason)
  const name = input.name.trim()
  if (!name) throw new Invalid('그룹 이름을 적어야 합니다.')
  if (name.length > 40) throw new Invalid('그룹 이름은 40자까지입니다.')
  const description = input.description?.trim() || null
  const memberIds = [...new Set(input.memberIds)]
  const { rows, overMax } = groupRows(input.levels)
  if (overMax.length) throw new Invalid(`선택할 수 없는 단계입니다 — ${overMax.map((a) => AREA_LABEL[a]).join(', ')}.`)

  const saved = await prisma.$transaction(async (tx) => {
    const dup = await tx.permGroup.findFirst({ where: { name, ...(input.id ? { id: { not: input.id } } : {}) }, select: { id: true } })
    if (dup) throw new Conflict(`"${name}" 그룹이 이미 있습니다.`)
    if (memberIds.length) {
      const found = await tx.user.findMany({ where: { id: { in: memberIds } }, select: { id: true, role: true } })
      if (found.length !== memberIds.length) throw new Invalid('없는 계정이 들어 있습니다.')
      if (found.some((u) => isSuperadmin(roleCtx(u.id, u.role)))) throw new Invalid('최고 관리자는 모든 권한을 가지므로 그룹에 넣지 않습니다.')
    }
    const affected = await impactOf(tx, input.id, input.levels, memberIds)
    // 권한 상승 알림(13-311) — 이 그룹의 지금 인원과 새 인원 모두를 저장 전후로 맞댄다
    const watched = [...new Set([
      ...memberIds,
      ...(input.id ? (await tx.userPermGroup.findMany({ where: { groupId: input.id }, select: { userId: true } })).map((m) => m.userId) : []),
    ])]
    const snapBefore = await permSnapshots(tx, watched)

    let id = input.id
    let before: { name: string; description: string | null; levels: Perms; members: string[] } | null = null
    if (id) {
      const g = await tx.permGroup.findUnique({
        where: { id }, select: { name: true, description: true, version: true, grants: true, members: { select: { userId: true } } },
      })
      if (!g) throw new NotFound()
      if (input.version !== undefined && input.version !== g.version) throw new Conflict('다른 사람이 먼저 수정했습니다. 화면을 새로고침하십시오.')
      before = { name: g.name, description: g.description, levels: levelsOf(g.grants), members: g.members.map((m) => m.userId).sort() }
      await tx.permGroup.update({ where: { id }, data: { name, description, version: { increment: 1 } } })
      await tx.permGroupGrant.deleteMany({ where: { groupId: id } })
    } else {
      id = (await tx.permGroup.create({ data: { name, description }, select: { id: true } })).id
    }
    if (rows.length) await tx.permGroupGrant.createMany({ data: rows.map((r) => ({ groupId: id!, ...r })) })

    const levels = levelsOf(rows)
    const configChanged = !before || before.name !== name || before.description !== description || diffPerms(before.levels, levels).length > 0
    if (configChanged) {
      await tx.permissionChange.create({
        data: {
          kind: 'GROUP_GRANT', targetGroupId: id, reason, changedBy: ctx.userId,
          before: before ? { name: before.name, description: before.description, levels: before.levels } : undefined,
          after: {
            name, description, levels,
            affected: affected.filter((x) => x.before !== x.after).map((x) => ({ userId: x.userId, area: x.area, before: x.before, after: x.after })),
          },
        },
      })
    }

    const had = before?.members ?? []
    const want = [...memberIds].sort()
    if (had.join() !== want.join()) {
      const removed = had.filter((u) => !want.includes(u))
      const added = want.filter((u) => !had.includes(u))
      if (removed.length) await tx.userPermGroup.deleteMany({ where: { groupId: id, userId: { in: removed } } })
      if (added.length) await tx.userPermGroup.createMany({ data: added.map((userId) => ({ userId, groupId: id!, assignedBy: ctx.userId })) })
      await tx.permissionChange.create({
        data: { kind: 'GROUP_MEMBER', targetGroupId: id, reason, changedBy: ctx.userId, before: { members: had }, after: { members: want } },
      })
    } else if (!configChanged) {
      throw new Invalid('변경된 것이 없습니다.')
    }
    return { id: id!, raised: raisedUsers(snapBefore, await permSnapshots(tx, watched)) }
  })
  await reportPrivilegeRaised(ctx, saved.raised, reason)
  return { id: saved.id }
}

/** 그룹 삭제 — **소속 인원이 있으면 막힌다**(02-data-model). 그룹을 지우면 사람의 권한이 말없이 줄어든다. */
export async function deleteGroup(ctx: Ctx, input: { id: string; reason: string }): Promise<void> {
  requireAdmin(ctx)
  const reason = reasonOf(input.reason)
  await prisma.$transaction(async (tx) => {
    const g = await tx.permGroup.findUnique({
      where: { id: input.id }, select: { name: true, description: true, grants: true, _count: { select: { members: true } } },
    })
    if (!g) throw new NotFound()
    if (g._count.members > 0) throw new Conflict(`소속 인원이 ${g._count.members}명 있는 그룹은 삭제할 수 없습니다. 먼저 인원을 빼십시오.`)
    await tx.permGroup.delete({ where: { id: input.id } })
    await tx.permissionChange.create({
      data: {
        kind: 'GROUP_GRANT', targetGroupId: input.id, reason, changedBy: ctx.userId,
        before: { name: g.name, description: g.description, levels: levelsOf(g.grants) }, after: { deleted: true },
      },
    })
  })
}

// ── 권한 변경 기록 · 실제 권한 내보내기 ─────────────────────

/** `permission_change(MANAGER)` 의 객체 이름 — "소프트웨어 · Sketchline" 처럼(core/app/access/manager.ts 가 적는 모양) */
function objectLabelOf(after: unknown): string | null {
  const a = typeof after === 'object' && after !== null ? (after as Record<string, unknown>) : {}
  if (typeof a.label !== 'string') return null
  const kind = a.object === 'software' ? '소프트웨어' : a.object === 'asset' ? '하드웨어' : a.object === 'shared' ? '공용 계정' : null
  return kind ? `${kind} · ${a.label}` : a.label
}

export const PERM_KIND_LABEL: Record<string, string> = {
  ROLE: '역할(옛 기록)',
  GROUP_MEMBER: '그룹 소속',
  GROUP_GRANT: '그룹 구성',
  USER_GRANT: '개별 권한',
  VISIBILITY: '정보 공개 범위',
  IP_RESTRICT: 'IP 제한 대상',
  SUPERADMIN: '최고 관리자 지정 · 해제',
  MANAGER: '관리 책임자',
}

export type PermChangeRowDto = {
  id: string
  at: string
  by: string
  kind: string
  target: string
  reason: string
  before: string
  after: string
}

/** 권한 변경 기록(screens.md "권한 변경 기록"). 최근 것부터. 펼치면 전 · 후. */
/**
 * 권한 변경 기록의 주소 조건(13-356 ① · 리뷰 R-270) — 직무 분리 보완 검토 "보기 →" 만 건다. 기간(한국 날짜)과 사람이 한 변경만(`source = USER`,
 * 완료 창 건수와 같은 기준). 화면 필터 칸은 없다(② 새 필터 칸 없음)
 */
export type PermChangeFilter = { from?: string; to?: string; userOnly?: boolean }

function permWhere(f: PermChangeFilter): Prisma.PermissionChangeWhereInput {
  const at = kstDayRange(f.from, f.to)
  return { ...(at ? { at } : {}), ...(f.userOnly ? { source: 'USER' } : {}) }
}

/** 주소 조건을 건 권한 변경 기록의 건수 — 결과 문장 "권한 변경만 · 2026년 하반기 · n건"(13-356 ③) */
export async function countPermissionChanges(ctx: Ctx, f: PermChangeFilter): Promise<number> {
  requireAdmin(ctx)
  return prisma.permissionChange.count({ where: permWhere(f) })
}

export async function listPermissionChanges(ctx: Ctx, opts: { take?: number } & PermChangeFilter = {}): Promise<PermChangeRowDto[]> {
  requireAdmin(ctx)
  const rows = await prisma.permissionChange.findMany({ where: permWhere(opts), orderBy: { at: 'desc' }, take: Math.min(opts.take ?? 200, 1000) })
  const userIds = [...new Set(rows.flatMap((r) => [r.changedBy, r.targetUserId]).filter((x): x is string => !!x))]
  const groupIds = [...new Set(rows.map((r) => r.targetGroupId).filter((x): x is string => !!x))]
  const [users, groups] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: userIds } }, select: { id: true, name: true, email: true } }),
    prisma.permGroup.findMany({ where: { id: { in: groupIds } }, select: { id: true, name: true } }),
  ])
  const uname = (id: string | null) => (id ? (users.find((u) => u.id === id)?.name || users.find((u) => u.id === id)?.email || '알 수 없는 계정') : null)
  const gname = (id: string | null, r: { after: unknown; before: unknown }) =>
    id ? groups.find((g) => g.id === id)?.name ?? (r.before as { name?: string } | null)?.name ?? '지운 그룹' : null
  return rows.map((r) => ({
    id: r.id,
    at: kstStamp(r.at),
    by: r.source === 'SYSTEM' ? '시스템' : uname(r.changedBy) ?? '—',
    kind: PERM_KIND_LABEL[r.kind] ?? r.kind,
    // 관리 책임자 줄은 대상이 계정 · 그룹이 아니라 객체다 — 전 · 후에 적은 객체 이름(단계 U-5)
    target: uname(r.targetUserId) ?? gname(r.targetGroupId, r) ?? objectLabelOf(r.after) ?? '—',
    reason: r.reason,
    before: r.before === null ? '—' : JSON.stringify(r.before),
    after: JSON.stringify(r.after),
  }))
}

const EXPORT_HEADER = ['이름', '이메일', '소속', '상태', '최고 관리자', 'IP 제한 대상', ...AREAS.map((a) => AREA_LABEL[a]), '근거']

/**
 * 실제 권한 내보내기(07-permissions "ISMS-P 관점" — 권한 검토 증적 2.5.5). 관리 권한이 있는 사람마다 실제 권한과 그 근거
 * (권한 그룹 · 개별 추가 · 관리 책임자 — 맡은 객체마다 "관리 책임자: {이름}", 2026-11-24 단계 U-5).
 * 퇴사로 로그인이 막힌 계정은 "퇴사 · 로그인 막음" 으로 함께 적는다(U3-7). 감싸기 · BOM · 수식 차단은 toCsv 가 한다.
 */
export async function exportEffectivePermissions(ctx: Ctx): Promise<string> {
  // 내려받기 지점이다 — 정책을 이 함수에서 바로 묻는다(07-permissions "내려받기 지점", tests/arch/authz.test.ts)
  if (!canManagePermissions(ctx)) throw new NotFound()
  const holders = await listPermissionHolders(ctx)
  const ids = holders.map((h) => h.userId)
  const [users, ctxs, grants, groups, restricted, managed] = await Promise.all([
    prisma.user.findMany({ where: { id: { in: ids } }, select: { id: true, email: true } }),
    permsOf(prisma, ids),
    grantsOf(prisma, ids),
    prisma.permGroup.findMany({ select: { id: true, name: true } }),
    prisma.ipRestrictedUser.findMany({ where: { userId: { in: ids } }, select: { userId: true } }),
    managedByUser(ctx),
  ])
  const gname = (id: string) => groups.find((g) => g.id === id)?.name ?? id
  return toCsv(EXPORT_HEADER, holders.map((h) => {
    const c = ctxs.get(h.userId)!
    const eff = h.superadmin ? MAX_LEVEL : c.perms
    const mine = grants.filter((g) => g.userId === h.userId)
    const basis = h.superadmin
      ? ['최고 관리자']
      : [
          ...new Set(mine.map((g) => (g.groupId ? `그룹: ${gname(g.groupId)}` : '개별 추가'))),
          ...(managed.get(h.userId) ?? []).map((m) => `관리 책임자: ${m.label}`),
        ]
    return [
      h.name, users.find((u) => u.id === h.userId)?.email ?? '', h.org ?? '', h.locked ? '퇴사 · 로그인 막음' : '사용 중',
      h.superadmin ? '예' : '', h.superadmin || restricted.some((r) => r.userId === h.userId) ? '예' : '',
      ...AREAS.map((a) => LEVEL_LABEL[eff[a]]), basis.join(' · '),
    ]
  }))
}

/**
 * 권한 그룹 구성원 후보(13-367 ②) — 임직원이 아니라 **로그인 계정**이다(권한 그룹은 계정에 붙는다). 최고 관리자와 로그인이 막힌 계정은 뺀다.
 * 둘째 줄은 이어진 임직원의 조직. 계정 이름 또는 그 조직 이름의 일부로 찾고(이메일로는 찾지 않는다, 13-362) 최대 20개,
 * 검색어가 없으면 20개 이하일 때만 전원. 이름 순.
 */
export async function listGroupMemberPick(ctx: Ctx, q: string | null): Promise<AccountPickListDto> {
  requireAdmin(ctx)
  const locked = (await prisma.loginLock.findMany({ select: { userId: true } })).map((l) => l.userId)
  const base: Prisma.UserWhereInput = { role: { not: 'SUPERADMIN' }, id: { notIn: locked } }
  const term = q?.trim() ?? ''
  let where = base
  if (term) {
    const ci = { contains: term, mode: 'insensitive' as const }
    const inOrg = await prisma.person.findMany({ where: { org: { name: ci } }, select: { id: true } })
    where = { AND: [base, { OR: [{ name: ci }, { personId: { in: inOrg.map((p) => p.id) } }] }] }
  }
  const users = await prisma.user.findMany({
    where, select: { id: true, name: true, email: true, personId: true },
    orderBy: [{ name: 'asc' }, { id: 'asc' }], take: PICK_LIMIT + 1,
  })
  if (!term && users.length > PICK_LIMIT) return { rows: [], all: false }
  const shown = users.slice(0, PICK_LIMIT)
  const linked = shown.flatMap((u) => (u.personId ? [u.personId] : []))
  const people = linked.length
    ? await prisma.person.findMany({ where: { id: { in: linked } }, select: { id: true, status: true, org: { select: { name: true } } } })
    : []
  const byId = new Map(people.map((p) => [p.id, p]))
  return {
    rows: shown.map((u) => {
      const p = u.personId ? byId.get(u.personId) : undefined
      return { id: u.id, name: u.name || u.email, orgName: p?.org?.name ?? null, status: (p?.status ?? 'ACTIVE') as AccountPickDto['status'] }
    }),
    all: !term,
  }
}
