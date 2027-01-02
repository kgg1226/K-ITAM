// 실제 권한 읽기 — 요청한 사람의 ctx(requireCtx)와 남의 실제 권한(알림 수신 · 알림함 대상 · 로그인 막기 · 권한 화면).
// 표는 core 의 넷과 ip_restricted_user 다(02-data-model "권한 그룹 넷"). 판정은 하지 않는다 — 값을 실어 policy.ts 에 넘긴다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import {
  effectivePerms, roleCtx, roleOf, type Ctx, type Perms,
} from '@/core/domain/auth/ctx'
import { isIpRestricted } from '@/core/domain/auth/policy'
import { parseVisibility } from '@/core/domain/auth/visibility'
import { parseFeaturesOn } from '@/core/domain/features'
import { sameText } from '@/core/infra/text-match'

/** 트랜잭션 안에서도 밖에서도 부른다. */
export type Db = Prisma.TransactionClient | typeof prisma

/** 로그인 계정과 같은 이메일의 사람으로 잇는 범위 — 재직 · 휴직(05-questions U3-5). 퇴사자는 잇지 않는다. */
export const LINKABLE_STATUS = ['ACTIVE', 'ON_LEAVE'] as const

type UserRow = { id: string; role: string; personId: string | null; email: string }

/** 사람마다 받은 권한(그룹들의 줄 + 개별 줄). 실제 권한 계산과 "그 권한을 준 그룹" 표시가 함께 쓴다. */
export type GrantSource = { userId: string; area: string; level: number; groupId: string | null }

/** 여러 사람의 받은 권한 줄을 한 번에 읽는다 — 질의 둘. */
export async function grantsOf(db: Db, userIds: readonly string[]): Promise<GrantSource[]> {
  if (userIds.length === 0) return []
  const ids = [...new Set(userIds)]
  const [members, own] = await Promise.all([
    db.userPermGroup.findMany({
      where: { userId: { in: ids } },
      select: { userId: true, groupId: true, group: { select: { grants: { select: { area: true, level: true } } } } },
    }),
    db.userPermGrant.findMany({ where: { userId: { in: ids } }, select: { userId: true, area: true, level: true } }),
  ])
  return [
    ...members.flatMap((m) => m.group.grants.map((g) => ({ userId: m.userId, area: g.area, level: g.level, groupId: m.groupId }))),
    ...own.map((g) => ({ ...g, groupId: null })),
  ]
}

/** 사람마다 실제 권한. 받은 줄이 없는 사람은 빈 권한이다. */
export function effectiveByUser(userIds: readonly string[], grants: readonly GrantSource[]): Map<string, Perms> {
  const by = new Map<string, GrantSource[]>(userIds.map((id) => [id, []]))
  for (const g of grants) by.get(g.userId)?.push(g)
  return new Map([...by].map(([id, gs]) => [id, effectivePerms(gs)]))
}

/**
 * **남의 실제 권한**(05-questions X-3). 판정 함수에 그대로 넘길 수 있게 사람마다 ctx 모양으로 돌려준다 —
 * 역할 · 실제 권한 · IP 제한 대상. 공개 범위는 싣지 않는다(남의 화면을 그리는 데 쓰지 않는다).
 * 없는 계정은 결과에 없다.
 */
export async function permsOf(db: Db, userIds: readonly string[]): Promise<Map<string, Ctx>> {
  const ids = [...new Set(userIds)]
  if (ids.length === 0) return new Map()
  const [users, grants, restricted] = await Promise.all([
    db.user.findMany({ where: { id: { in: ids } }, select: { id: true, role: true, personId: true } }),
    grantsOf(db, ids),
    db.ipRestrictedUser.findMany({ where: { userId: { in: ids } }, select: { userId: true } }),
  ])
  const perms = effectiveByUser(ids, grants)
  const listed = new Set(restricted.map((r) => r.userId))
  return new Map(
    users.map((u) => [
      u.id,
      { ...roleCtx(u.id, u.role), personId: u.personId, perms: perms.get(u.id)!, ipRestricted: listed.has(u.id) },
    ]),
  )
}

/**
 * 로그인한 사람의 ctx(requireCtx 가 요청마다 한 번 부른다 — 05-questions U3-2). 실제 권한 · IP 제한 대상을 싣고,
 * `personId` 가 비어 있으면 **같은 이메일(대소문자 무시)의 재직자**로 메모리에서만 채운다(03-flows 22, U3-5 — 저장하지 않는다).
 * 정보 공개 범위(`app_setting.visibility`)도 함께 싣는다 — 판정은 메모리에서 끝난다(07-permissions "코드", 단계 U-4).
 */
export async function ctxOfUser(db: Db, u: UserRow): Promise<Ctx> {
  const [grants, listed, setting, person] = await Promise.all([
    grantsOf(db, [u.id]),
    db.ipRestrictedUser.count({ where: { userId: u.id } }),
    db.appSetting.findUnique({ where: { id: 1 }, select: { visibility: true, featuresOn: true } }),
    u.personId
      ? Promise.resolve(null)
      : db.person.findFirst({
          where: { email: sameText(u.email.trim()), status: { in: [...LINKABLE_STATUS] } },
          select: { id: true },
        }),
  ])
  return {
    userId: u.id,
    personId: u.personId ?? person?.id ?? null,
    role: roleOf(u.role),
    perms: effectivePerms(grants),
    visibility: parseVisibility(setting?.visibility),
    ipRestricted: listed > 0,
    features: parseFeaturesOn(setting?.featuresOn),
  }
}

/**
 * IP 제한 대상인가 — **명단만 읽는다**(05-questions U3-2). proxy 와 로그인 훅은 requireCtx 를 쓰지 않으므로 이것을 부른다.
 * 최고 관리자는 명단과 관계없이 대상이다(03-decisions 7-8) — 그때는 표를 읽지 않는다.
 */
export async function isIpRestrictedUser(db: Db, userId: string, role: unknown): Promise<boolean> {
  if (isIpRestricted(roleCtx(userId, role))) return true
  return (await db.ipRestrictedUser.count({ where: { userId } })) > 0
}

/**
 * IP 제한 대상의 수 — 접속 보안 화면 첫 줄(screens.md "IP 제한 설정", 03-flows 2). 로그인이 막힌 계정은 세지 않는다 —
 * 들어올 수 없는 계정은 제한할 것도 없다. 명단에 든 최고 관리자는 최고 관리자로만 센다.
 */
export async function countIpRestricted(db: Db): Promise<{ superadmins: number; listed: number }> {
  const locked = (await db.loginLock.findMany({ select: { userId: true } })).map((l) => l.userId)
  const supers = (await db.user.findMany({ where: { role: 'SUPERADMIN', id: { notIn: locked } }, select: { id: true } }))
    .map((u) => u.id)
  const listed = await db.ipRestrictedUser.count({ where: { userId: { notIn: [...locked, ...supers] } } })
  return { superadmins: supers.length, listed }
}

/** 사람이 든 권한 그룹의 이름 — 우상단 프로필의 역할 칸(시안: "홍길동 · 자산 담당자"). 이름 순. */
export async function groupNamesOf(userId: string, db: Db = prisma): Promise<string[]> {
  const rows = await db.userPermGroup.findMany({ where: { userId }, select: { group: { select: { name: true } } } })
  return rows.map((r) => r.group.name).sort((a, b) => a.localeCompare(b, 'ko'))
}

/**
 * 사람마다 이어진 로그인 계정 — 관리 책임자 지정의 자격(05-questions U5-1 (다))과 그 사람에게 가는 알림(U5-4)이 쓴다.
 * 잇는 규칙은 `ctxOfUser` 와 같다: 계정의 `personId` 가 그 사람이거나, 비어 있으면 **같은 이메일(대소문자 무시)**.
 * 재직 · 휴직인 사람만 잇고(`LINKABLE_STATUS`), 로그인이 막힌 계정은 뺀다 — 받을 수도 맡을 수도 없다.
 * `personIds` 를 비우면 모든 재직 · 휴직자를 본다(관리 책임자로 고를 수 있는 사람 목록).
 */
export async function linkedUsersByPerson(db: Db, personIds?: readonly string[]): Promise<Map<string, string[]>> {
  const out = new Map<string, string[]>()
  if (personIds && personIds.length === 0) return out
  const people = await db.person.findMany({
    where: { status: { in: [...LINKABLE_STATUS] }, ...(personIds ? { id: { in: [...new Set(personIds)] } } : {}) },
    select: { id: true, email: true },
  })
  if (people.length === 0) return out
  const byEmail = new Map(people.map((p) => [p.email.trim().toLowerCase(), p.id]))
  const ids = new Set(people.map((p) => p.id))
  const users = await db.user.findMany({
    where: {
      OR: [
        { personId: { in: [...ids] } },
        { personId: null, email: sameText([...byEmail.keys()]) },
      ],
    },
    select: { id: true, personId: true, email: true },
  })
  const locked = new Set(
    (await db.loginLock.findMany({ where: { userId: { in: users.map((u) => u.id) } }, select: { userId: true } })).map((l) => l.userId),
  )
  for (const u of users) {
    if (locked.has(u.id)) continue
    const pid = u.personId && ids.has(u.personId) ? u.personId : byEmail.get(u.email.trim().toLowerCase())
    if (!pid) continue
    out.set(pid, [...(out.get(pid) ?? []), u.id])
  }
  return out
}
