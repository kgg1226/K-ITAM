// 최고 관리자 이관 · 해제(03-flows 4 · 22). 지정 · 해제의 판정과 기록은 admin.ts 의 `setSuperadminTx` 하나를 함께 쓴다.
// 이관은 새 최고 관리자 지정 · 내 최고 관리자 해제 · 이관한 뒤 내 권한을 한 트랜잭션에서 처리한다(절대 규칙 6).

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { hashPassword } from '@/lib/password'
import { roleCtx, type Ctx } from '@/core/domain/auth/ctx'
import { canSetSuperadmin, isSuperadmin } from '@/core/domain/auth/policy'
import type { AfterTransfer } from '@/core/domain/auth/login-list'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { lockSuperadminRows } from '@/core/app/account/lock'
import { permSnapshots, raisedUsers, reportPrivilegeRaised } from '@/core/app/notify/anomaly'
import {
  PICK_LIMIT, lastLoginOutside, peopleOf, reasonOf, requireAdmin, saveGrantsTx, saveGroupsTx, setSuperadminTx, setTempPasswordTx,
  tempPassword, type AccountPickDto, type AccountPickListDto,
} from './admin'
import { isCompanyLoginOn } from './company'

type Tx = Prisma.TransactionClient

const USER_SELECT = { id: true, name: true, email: true, role: true, personId: true } as const

/**
 * 새 최고 관리자 후보 — 재직 · 휴직 임직원과 연결되고 차단되지 않은 일반 계정(id 는 임직원이 아니라 계정의 id).
 * 한 번도 로그인하지 않은 계정은 `blocked` — 임시 비밀번호를 잃으면 아무도 로그인하지 못하므로 이관 대상이 아니다.
 * 최대 20명, 검색어가 없으면 20명 이하일 때만 전원(`listGrantPick` 과 같은 규칙).
 */
export async function listTransferPick(ctx: Ctx, q: string | null): Promise<AccountPickListDto> {
  requireAdmin(ctx)
  const locked = (await prisma.loginLock.findMany({ select: { userId: true } })).map((l) => l.userId)
  const users = await prisma.user.findMany({ where: { role: { not: 'SUPERADMIN' }, id: { notIn: locked } }, select: USER_SELECT })
  const people = await peopleOf(prisma, users)
  const term = q?.trim().toLowerCase() ?? ''
  const found = users
    .flatMap((u) => {
      const p = people.get(u.id)
      return p && p.status !== 'LEFT' ? [{ u, p }] : []
    })
    .filter(({ u, p }) => !term || [p.name, p.org?.name ?? '', u.email].some((v) => v.toLowerCase().includes(term)))
    .sort((a, b) => a.p.name.localeCompare(b.p.name, 'ko') || a.u.email.localeCompare(b.u.email))
  if (!term && found.length > PICK_LIMIT) return { rows: [], all: false }
  const shown = found.slice(0, PICK_LIMIT)
  const signedIn = new Set((await prisma.loginLog.groupBy({
    by: ['userId'], where: { userId: { in: shown.map(({ u }) => u.id) }, result: 'SUCCESS' },
  })).map((l) => l.userId))
  return {
    rows: shown.map(({ u, p }) => ({
      id: u.id, name: p.name, orgName: [p.org?.name, u.email].filter(Boolean).join(' · '),
      status: p.status as AccountPickDto['status'], blocked: !signedIn.has(u.id),
    })),
    all: !term,
  }
}

export type TransferInput = {
  /** 새 최고 관리자의 계정 */
  toUserId: string
  /** 이관한 뒤 내 권한. 내 계정이 임직원과 연결되지 않았으면 로그인이 차단되므로 쓰지 않는다 */
  mine: AfterTransfer
  reason: string
}

/** 이관하는 사람 — 최고 관리자 행을 잠근 뒤 다시 읽는다. 화면을 연 뒤에 해제 · 차단된 계정의 요청을 거른다 */
async function actingSuperadmin(tx: Tx, ctx: Ctx) {
  await lockSuperadminRows(tx)
  const me = await tx.user.findUnique({ where: { id: ctx.userId }, select: USER_SELECT })
  if (!me || !isSuperadmin(roleCtx(me.id, me.role)) || (await tx.loginLock.count({ where: { userId: me.id } })) > 0) throw new NotFound()
  return me
}

/**
 * 최고 관리자 이관 — 새 최고 관리자를 지정하고, 같은 트랜잭션에서 내 최고 관리자를 해제해 선택한 권한 그룹 하나(또는 권한 없음)로 바꾼다.
 * "최고 관리자 유지" 면 지정만 한다. 바뀐 종류마다 `permission_change` 한 줄이 같은 사유로 남고, 바뀐 계정의 세션을 끊는다.
 *
 * 내가 최고 관리자에서 빠질 때는 새 최고 관리자가 바로 로그인할 수 있는지 먼저 본다 — 로그인한 적 있음 · IP 제한 허용 목록 안.
 * 회사 계정으로만 로그인하던 사람은 최고 관리자가 되면 비밀번호로 로그인해야 하므로(03-flows 32) 임시 비밀번호를 함께 만든다.
 */
export async function transferSuperadmin(
  ctx: Ctx, input: TransferInput,
): Promise<{ signedOut: boolean; tempPassword: string | null }> {
  requireAdmin(ctx)
  if (!canSetSuperadmin(ctx)) throw new Forbidden()
  const reason = reasonOf(input.reason)
  if (input.toUserId === ctx.userId) throw new Invalid('다른 사람을 선택해야 합니다.')
  const password = isCompanyLoginOn() ? tempPassword() : null
  const hash = password ? await hashPassword(password) : null
  const outside = await lastLoginOutside(input.toUserId)

  const done = await prisma.$transaction(async (tx) => {
    const me = await actingSuperadmin(tx, ctx)
    const to = await tx.user.findUnique({ where: { id: input.toUserId }, select: USER_SELECT })
    if (!to) throw new NotFound()
    if (isSuperadmin(roleCtx(to.id, to.role))) throw new Conflict('이미 최고 관리자입니다.')
    if ((await tx.loginLog.count({ where: { userId: to.id, result: 'SUCCESS' } })) === 0) {
      throw new Conflict('아직 로그인한 적이 없는 계정에는 이관할 수 없습니다. 먼저 한 번 로그인하게 하십시오.')
    }
    // 연결되지 않은 계정의 판정은 `lockDefaultAccountsTx` 와 같다
    const linked = me.personId !== null || (await peopleOf(tx, [me])).has(me.id)
    const leaving = !linked || input.mine.kind !== 'KEEP'
    if (leaving && outside) {
      throw new Conflict('최고 관리자는 허용된 IP 에서만 로그인할 수 있습니다. 새 최고 관리자의 최근 로그인 IP 가 허용 목록 밖입니다. [접속 보안]에서 IP 를 추가한 뒤 이관하십시오.')
    }

    const watched = [to.id, me.id]
    const before = await permSnapshots(tx, watched)
    // 새 최고 관리자를 먼저 지정한다 — 로그인할 수 있는 최고 관리자가 한 명도 없는 상태를 지나지 않는다
    await setSuperadminTx(tx, ctx, to, true, reason)
    const issued = hash !== null && (await tx.account.count({ where: { userId: to.id, providerId: 'credential' } })) === 0
    if (issued) await setTempPasswordTx(tx, ctx, to.id, hash)
    // 연결되지 않은 내 계정은 지정할 때 이미 로그인이 차단되었다(`lockDefaultAccountsTx`)
    if (linked && input.mine.kind !== 'KEEP') {
      const groupIds = input.mine.kind === 'GROUP' ? [input.mine.groupId] : []
      await setSuperadminTx(tx, ctx, me, false, reason)
      // 최고 관리자가 되기 전의 그룹 · 개별 권한이 남아 있을 수 있다 — 선택한 권한만 남긴다
      await saveGroupsTx(tx, ctx, me.id, groupIds, reason)
      await saveGrantsTx(tx, ctx, me.id, groupIds, {}, reason)
    }
    return { signedOut: leaving, issued, raised: raisedUsers(before, await permSnapshots(tx, watched)) }
  })
  // 커밋 뒤 — 알림이 실패해도 이관은 되돌아가지 않는다
  await reportPrivilegeRaised(ctx, done.raised, reason)
  return { signedOut: done.signedOut, tempPassword: done.issued ? password : null }
}

/**
 * 다른 최고 관리자 해제 — 그룹 · 개별 권한은 그대로 둔다. 로그인할 수 있는 마지막 최고 관리자는 해제할 수 없다(13-410).
 * 본인은 [이관]으로 새 최고 관리자를 정하면서 내려놓는다.
 */
export async function releaseSuperadmin(ctx: Ctx, input: { userId: string; reason: string }): Promise<void> {
  requireAdmin(ctx)
  if (!canSetSuperadmin(ctx)) throw new Forbidden()
  const reason = reasonOf(input.reason)
  if (input.userId === ctx.userId) throw new Invalid('본인 계정은 [이관]에서 변경하십시오.')
  await prisma.$transaction(async (tx) => {
    await actingSuperadmin(tx, ctx)
    const u = await tx.user.findUnique({ where: { id: input.userId }, select: USER_SELECT })
    if (!u) throw new NotFound()
    if (!isSuperadmin(roleCtx(u.id, u.role))) throw new Conflict('이미 최고 관리자가 아닙니다.')
    await setSuperadminTx(tx, ctx, u, false, reason)
  })
}
