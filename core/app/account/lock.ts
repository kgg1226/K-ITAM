// 퇴사자의 로그인 계정 — 퇴사 처리 때 막고, 파기 때 가린다(2026-11-19, 03-flows 18 · 03-decisions F-1).
//
// user · session 은 core 의 표다. 퇴사 처리와 파기는 directory 의 동작이므로 directory 가 자기 트랜잭션(tx)을
// 넘겨 이 창구를 부른다 — 사람 상태 변경 · 계정 막기 · 이력이 한 트랜잭션이다(절대 규칙 6).

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { roleCtx, type Ctx } from '@/core/domain/auth/ctx'
import { isSuperadmin } from '@/core/domain/auth/policy'
import { Conflict } from '@/core/domain/errors'
import { writeChangeLog } from '@/core/app/record/change-log'
import { endAllForLockTx } from '@/core/app/access/multi-device'
import { sameText } from '@/core/infra/text-match'

type Tx = Prisma.TransactionClient

/** 파기한 사람 · 계정의 이름. 원래 값에서 만들지 않는다 — 되돌릴 수 없다(03-flows 18). */
export const DISPOSED_NAME = '파기됨'

/** 파기한 사람 · 계정의 이메일. 행마다 다르게(유일 제약) 하되 원래 값과는 상관없는 id 로 만든다. */
const DISPOSED_DOMAIN = '@disposed.invalid'
export const disposedEmail = (id: string) => `disposed-${id}${DISPOSED_DOMAIN}`
/** 파기로 가린 계정인가 — 로그인 계정 목록에서 뺀다 */
export const isDisposedEmail = (email: string) => email.endsWith(DISPOSED_DOMAIN)

/** 최고 관리자가 삭제한 계정의 `login_lock.reason`(03-flows 22 "계정 삭제", 13-459). 퇴사 처리 · 퇴사 되돌리기는 이 줄을 바꾸지 않는다 */
export const ACCOUNT_DELETED = 'ACCOUNT_DELETED'

/** 삭제한 계정의 id — 계정 목록 · 내보내기에서 뺀다 */
export async function deletedAccountIds(db: Tx | typeof prisma): Promise<string[]> {
  return (await db.loginLock.findMany({ where: { reason: ACCOUNT_DELETED }, select: { userId: true } })).map((l) => l.userId)
}

/** 이 로그인 계정은 막혔나. 로그인 뒤처리가 비밀번호가 맞은 뒤에 묻는다. */
export async function isLoginLocked(userId: string): Promise<boolean> {
  return (await prisma.loginLock.count({ where: { userId } })) > 0
}

/**
 * 사람과 같은 이메일의 로그인 계정. 대소문자를 가리지 않는다. 로그인 계정과 사람을 잇는 칸(`user.personId`)은
 * 채우는 곳이 없어 이메일로 찾는다(03-decisions "확정 (2026-11-19, 둘째)").
 */
async function loginOfEmail(tx: Tx, email: string) {
  return tx.user.findFirst({
    where: { email: sameText(email.trim()) },
    select: { id: true, role: true },
  })
}

/**
 * 변경 이력 대상 글에 적는 로그인 계정의 말(03-decisions 13-159 ④) — 이어진 임직원의 이름, 없으면 로그인 아이디(로그인에 쓰는 이메일).
 * 내부 id 조각은 쓰지 않는다. 이어진 사람은 `personId` 로, 없으면 같은 이메일의 사람으로 찾는다(`loginOfEmail` 과 같은 규칙).
 * 파기한 대상(계정 가림)은 이 함수를 쓰지 않는다 — 가릴 것이 이름이라 id 앞 여덟 자리로 둔다.
 *
 * 이름은 변경 이력 화면(`change_log` 조회 권한자)에 보이고, 내보내기에서 가림을 켜면 대상 칸째 빠진다(13-31) — 사람 대상 줄과 같다.
 * 파기 뒤에도 이미 적은 이름은 남고 3년 정리로 사라진다(03-flows 18).
 */
export async function loginWordOf(tx: Tx, userId: string): Promise<string> {
  const u = await tx.user.findUnique({ where: { id: userId }, select: { email: true, personId: true } })
  if (!u) return userId.slice(0, 8)
  const p = u.personId
    ? await tx.person.findUnique({ where: { id: u.personId }, select: { name: true } })
    : await tx.person.findFirst({ where: { email: sameText(u.email.trim()) }, select: { name: true } })
  return p?.name ?? u.email
}

/** 최고 관리자 행을 잠근다 — 지정 · 해제 · 이관이 동시에 와도 하나씩 판정한다 */
export async function lockSuperadminRows(tx: Tx): Promise<void> {
  await tx.$queryRaw`SELECT 1 FROM "user" WHERE role = 'SUPERADMIN' ORDER BY id FOR UPDATE`
}

/**
 * 이 계정 말고 로그인할 수 있는 최고 관리자의 수 — 최고 관리자 해제와 퇴사 처리가 같은 판정을 쓴다(03-decisions 13-410 · 리뷰 R-363).
 * 막히지 않은 계정이면 임직원과 연결되지 않은 기본 계정도 센다. 최고 관리자 행을 잠근 뒤 세므로 두 최고 관리자가 동시에
 * 서로를 해제해도 한 명은 남는다.
 */
export async function countOtherSuperadmins(tx: Tx, userId: string): Promise<number> {
  await lockSuperadminRows(tx)
  const locked = (await tx.loginLock.findMany({ select: { userId: true } })).map((l) => l.userId)
  return tx.user.count({ where: { role: 'SUPERADMIN', id: { notIn: [userId, ...locked] } } })
}

/**
 * 퇴사 처리 때 그 사람의 로그인 계정을 막는다 — `login_lock` 한 줄, 세션 모두 끊기, 이력 `LOGIN_LOCK`.
 * 같은 이메일의 계정이 없으면 막을 것이 없다.
 *
 * **스스로를 막지 않는다** — 둘 다 퇴사 처리 전체를 되돌린다(같은 트랜잭션).
 * ① 퇴사 처리하는 사람 자신의 계정. ② 막히지 않은 마지막 시스템 운영자 계정 — 막으면 들어올 사람이 없다.
 */
export async function lockLoginOfPerson(
  tx: Tx,
  ctx: Ctx,
  person: { id: string; email: string },
): Promise<{ lockedUserId: string | null }> {
  const login = await loginOfEmail(tx, person.email)
  if (!login) return { lockedUserId: null }
  // 이미 삭제한 계정 — 로그인할 수 없고, 퇴사를 되돌려도 살아나지 않는다(13-459)
  if ((await tx.loginLock.count({ where: { userId: login.id, reason: ACCOUNT_DELETED } })) > 0) return { lockedUserId: null }
  if (login.id === ctx.userId) {
    throw new Conflict('이 사람의 이메일이 지금 로그인한 계정과 같습니다. 자기 계정은 막을 수 없으니 다른 최고 관리자가 퇴사 처리해야 합니다.')
  }
  if (isSuperadmin(roleCtx(login.id, login.role)) && (await countOtherSuperadmins(tx, login.id)) === 0) {
    throw new Conflict('이 사람의 로그인 계정은 막히지 않은 마지막 최고 관리자 계정입니다. 막으면 들어올 사람이 없어집니다.')
  }

  await tx.loginLock.upsert({
    where: { userId: login.id },
    create: { userId: login.id, personId: person.id, reason: 'PERSON_LEFT', lockedBy: ctx.userId },
    update: {},
  })
  // 세션을 모두 끝내고 등록 기기를 모두 해제한다(13-348 ⑥) — 끝낸 세션마다 로그인 이력 `ENDED` 줄
  const ended = await endAllForLockTx(tx, ctx, login.id)
  // 대상 글은 그 사람 이름(13-159 ④). 이메일은 적지 않는다
  await writeChangeLog(tx, ctx, {
    entity: 'user', entityId: login.id, type: 'LOGIN_LOCK',
    label: `로그인 차단 — 퇴사 처리(${await loginWordOf(tx, login.id)})`,
    action: 'UPDATE', before: null, after: { reason: 'PERSON_LEFT', sessionsEnded: ended.sessionsEnded, devicesRevoked: ended.devicesRevoked },
  })
  return { lockedUserId: login.id }
}

/**
 * 퇴사를 되돌릴 때 같은 이메일의 로그인 계정의 막음을 지운다 — 이력 `LOGIN_UNLOCK`(01-structure R-23, 03-flows 18).
 * **끊었던 세션은 되살리지 않는다** — 다시 로그인하면 된다. 계정이 없거나 막혀 있지 않으면 할 것이 없다.
 */
export async function unlockLoginOfPerson(
  tx: Tx,
  ctx: Ctx,
  person: { email: string },
): Promise<{ unlockedUserId: string | null }> {
  const login = await loginOfEmail(tx, person.email)
  if (!login) return { unlockedUserId: null }
  const { count } = await tx.loginLock.deleteMany({ where: { userId: login.id, reason: { not: ACCOUNT_DELETED } } })
  if (count === 0) return { unlockedUserId: null }
  // 대상 글은 그 사람 이름(13-159 ④). 이메일은 적지 않는다
  await writeChangeLog(tx, ctx, {
    entity: 'user', entityId: login.id, type: 'LOGIN_UNLOCK',
    label: `로그인 차단 해제 — 퇴사 취소(${await loginWordOf(tx, login.id)})`,
    action: 'UPDATE', before: { reason: 'PERSON_LEFT' }, after: null,
  })
  return { unlockedUserId: login.id }
}

/**
 * 임직원의 이름을 변경할 때 연결된 로그인 계정의 이름도 변경한다(docs/flows/directory 18 "이름을 변경할 때", 13-438 · 리뷰 R-397).
 * 계정은 `user.personId` 로 찾고, 연결된 계정이 없으면 같은 이메일이면서 `personId` 가 빈 계정으로 찾는다.
 * 이력은 남기지 않는다 — 호출하는 쪽의 `PERSON_UPDATE` 한 줄에 이전 이름과 새 이름이 있다.
 */
export async function renameLoginOfPerson(tx: Tx, person: { id: string; email: string; name: string }): Promise<number> {
  const linked = await tx.user.updateMany({ where: { personId: person.id, NOT: { name: person.name } }, data: { name: person.name } })
  if (linked.count > 0 || (await tx.user.count({ where: { personId: person.id } })) > 0) return linked.count
  const byEmail = await tx.user.updateMany({
    where: { personId: null, email: sameText(person.email.trim()), NOT: { name: person.name } },
    data: { name: person.name },
  })
  return byEmail.count
}

/**
 * 파기 때 그 사람의 로그인 계정의 이름 · 이메일을 가린다. 세션도 끊는다. 막음은 그대로다.
 * `email` 은 **가리기 전의** 사람 이메일이다 — 사람 행을 먼저 가리면 찾을 수 없다.
 */
export async function maskLoginOfEmail(tx: Tx, ctx: Ctx, email: string): Promise<{ maskedUserId: string | null }> {
  const login = await loginOfEmail(tx, email)
  if (!login) return { maskedUserId: null }
  // 사진 주소를 비우고 회사 계정의 연결(공급자의 고유 번호)을 삭제한다 — 다시 입사한 사람의 첫 로그인이 이 계정에 연결되지 않는다(13-438)
  await tx.user.update({ where: { id: login.id }, data: { name: DISPOSED_NAME, email: disposedEmail(login.id), image: null } })
  await tx.account.deleteMany({ where: { userId: login.id, providerId: { not: 'credential' } } })
  await tx.session.deleteMany({ where: { userId: login.id } })
  // 파기 — 가릴 것이 이름이라 id 앞 여덟 자리로 둔다(13-159 ④ 의 예외)
  await writeChangeLog(tx, ctx, {
    entity: 'user', entityId: login.id, type: 'LOGIN_MASK',
    label: `계정 마스킹 — 파기(계정 ${login.id.slice(0, 8)})`,
    action: 'UPDATE', before: null, after: { masked: true },
  })
  return { maskedUserId: login.id }
}
