// 로그인 계정 삭제(03-flows 22 "계정 삭제", 03-decisions 13-459). 최고 관리자만.
// `user` 행은 남긴다 — 변경 이력 · 로그인 이력의 수행자를 알 수 있어야 하고, 행이 없으면 시드가 기본 계정을 다시 만든다.
// 삭제한 계정인지는 `login_lock.reason` 하나로 판정한다(core/app/account/lock.ts `ACCOUNT_DELETED`).

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { roleCtx, type Ctx } from '@/core/domain/auth/ctx'
import { canSetSuperadmin, isSuperadmin } from '@/core/domain/auth/policy'
import { Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { ACCOUNT_DELETED, loginWordOf } from '@/core/app/account/lock'
import { writeChangeLog } from '@/core/app/record/change-log'
import { reasonOf, requireAdmin, saveGrantsTx, saveGroupsTx, saveIpRestrictTx, setSuperadminTx } from './admin'
import { endAllForLockTx } from './multi-device'
import { actingSuperadmin } from './superadmin'

/**
 * 계정 삭제 — 권한 회수 · 로그인 수단 삭제 · 세션 종료 · 기록이 한 트랜잭션이다(절대 규칙 6).
 * 로그인할 수 있는 마지막 최고 관리자는 `setSuperadminTx` 가 거절한다(13-410). 임직원의 계정은 [계정 생성]으로 다시 만든다(`grantAccount`).
 */
export async function deleteAccount(ctx: Ctx, input: { userId: string; reason: string }): Promise<void> {
  requireAdmin(ctx)
  if (!canSetSuperadmin(ctx)) throw new Forbidden()
  const reason = reasonOf(input.reason)
  if (input.userId === ctx.userId) throw new Invalid('본인 계정은 삭제할 수 없습니다.')
  await prisma.$transaction(async (tx) => {
    await actingSuperadmin(tx, ctx)
    const u = await tx.user.findUnique({ where: { id: input.userId }, select: { id: true, role: true, personId: true, email: true } })
    const lock = await tx.loginLock.findUnique({ where: { userId: input.userId }, select: { reason: true } })
    if (!u || lock?.reason === ACCOUNT_DELETED) throw new NotFound()

    // 세션을 먼저 끝낸다 — 끝낸 세션마다 로그인 이력 `ENDED` 줄이 남는다(최고 관리자 해제는 세션 행만 지운다)
    const ended = await endAllForLockTx(tx, ctx, u.id)
    await revokeAccessTx(tx, ctx, u, reason)
    // 로그인 수단 — 비밀번호 해시 · 회사 계정 연결 · 패스키
    await tx.account.deleteMany({ where: { userId: u.id } })
    await tx.passkey.deleteMany({ where: { userId: u.id } })
    await tx.loginLock.upsert({
      where: { userId: u.id },
      create: { userId: u.id, personId: u.personId, reason: ACCOUNT_DELETED, lockedBy: ctx.userId },
      update: { reason: ACCOUNT_DELETED, lockedBy: ctx.userId, lockedAt: new Date() },
    })
    await tx.permissionChange.create({
      data: {
        kind: 'ACCOUNT_DELETE', targetUserId: u.id, reason, changedBy: ctx.userId,
        before: { accountDeleted: false }, after: { accountDeleted: true, sessionsEnded: ended.sessionsEnded },
      },
    })
    await writeChangeLog(tx, ctx, {
      entity: 'user', entityId: u.id, type: 'USER_DELETE',
      label: `계정 삭제(${await loginWordOf(tx, u.id)})`,
      action: 'DELETE', before: null, after: { sessionsEnded: ended.sessionsEnded, devicesRevoked: ended.devicesRevoked },
    })
  })
}

type Tx = Prisma.TransactionClient

/**
 * 계정의 권한을 모두 회수한다 — 최고 관리자 지정 · 권한 그룹 · 개별 권한 · IP 제한 대상 · 알림 수신 지정. 바뀐 것마다 `permission_change` 한 줄.
 * 계정 삭제와 임직원 파기가 같은 처리를 쓴다(docs/flows/directory.md 18 "파기", 13-467 · 리뷰 R-433). **부르는 쪽의 트랜잭션 안에서만** 부른다.
 */
export async function revokeAccessTx(
  tx: Tx, ctx: Ctx, u: { id: string; role: string; personId: string | null; email: string }, reason: string,
): Promise<void> {
  if (isSuperadmin(roleCtx(u.id, u.role))) await setSuperadminTx(tx, ctx, u, false, reason)
  await saveGroupsTx(tx, ctx, u.id, [], reason)
  await saveGrantsTx(tx, ctx, u.id, [], {}, reason)
  await saveIpRestrictTx(tx, ctx, u.id, false, reason, true)
  await tx.notificationReceiver.deleteMany({ where: { userId: u.id } })
}

/** 파기로 가린 계정의 권한 회수 — `maskLoginOfEmail` 뒤에 같은 트랜잭션에서 부른다(directory 파기) */
export async function revokeDisposedLoginTx(tx: Tx, ctx: Ctx, userId: string): Promise<void> {
  const u = await tx.user.findUnique({ where: { id: userId }, select: { id: true, role: true, personId: true, email: true } })
  if (u) await revokeAccessTx(tx, ctx, u, DISPOSE_REASON)
}

/** 파기에 따른 권한 회수의 사유(`permission_change.reason`) */
const DISPOSE_REASON = '임직원 파기'
