// SSH 복구 — 화면에 들어올 수 없을 때 서버에서 직접 푼다(03-flows 2·3).
// scripts/ 의 두 파일이 부른다. 사람이 화면에서 누른 것이 아니므로 수행자 없이 source=system 으로
// 남긴다 — 누가 언제 보호를 풀었는지 모르는 상태를 남기지 않는다.

import { randomBytes } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { writeSystemChangeLog } from '@/core/app/record/change-log'
import { loginWordOf } from '@/core/app/account/lock'
import { hashPassword } from '@/lib/password'
import { sameText } from '@/core/infra/text-match'

/** IP 제한을 끈다. 허용 목록은 그대로 둔다 — 회선이 바뀐 뒤 목록만 고쳐 다시 켤 수 있게. */
export async function disableIpGuardFromShell(): Promise<{ wasEnabled: boolean }> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.ipSetting.findUnique({ where: { id: 1 } })
    if (!before?.enabled) return { wasEnabled: false }
    const after = await tx.ipSetting.update({
      where: { id: 1 },
      data: { enabled: false, pendingUntil: null, confirmedAt: null, version: { increment: 1 } },
    })
    await writeSystemChangeLog(tx, {
      entity: 'ip_setting', entityId: '1',
      type: 'IP_GUARD_UPDATE', label: 'IP 제한 꺼짐 — SSH 복구 스크립트',
      action: 'UPDATE', before, after,
    })
    return { wasEnabled: true }
  })
}

/** 이 IP 의 살아 있는 차단을 푼다. 사무실 NAT 로 시스템 운영자까지 막힌 경우를 위한 길이다. */
export async function releaseBlockFromShell(ip: string): Promise<{ released: boolean }> {
  return prisma.$transaction(async (tx) => {
    const before = await tx.block.findFirst({ where: { ip, releasedAt: null } })
    if (!before) return { released: false }
    const after = await tx.block.update({
      where: { id: before.id },
      data: { releasedAt: new Date(), releasedBy: null, version: { increment: 1 } },
    })
    await writeSystemChangeLog(tx, {
      entity: 'block', entityId: before.id,
      type: 'BLOCK_RELEASE', label: `${ip} — SSH 복구 스크립트`,
      action: 'UPDATE', before, after,
    })
    return { released: true }
  })
}

/** 임시 비밀번호의 바이트 수. base64url 로 24자 — 새로 정할 때의 최소 길이(15자, 13-306)도 넘는다. */
const TEMP_PASSWORD_BYTES = 18

export type PasswordResetResult =
  /** 바꿨다. `password` 는 터미널에 **한 번만** 보인다 — 어디에도 저장하지 않는다. */
  | { result: 'RESET'; password: string }
  /** 그 이메일의 계정이 없다. */
  | { result: 'NO_USER' }
  /** 퇴사로 막힌 계정이다. 바꿔도 로그인이 거부되므로 아무것도 바꾸지 않는다(03-flows 18). */
  | { result: 'LOCKED' }
  /** 비밀번호로 로그인하는 계정이 아니다(SSO 만). 바꿀 비밀번호가 없다. */
  | { result: 'NO_PASSWORD' }

/**
 * 시스템 운영자가 비밀번호를 잊었을 때 서버에서 임시 비밀번호를 낸다(03-flows 19, 01-structure R-22).
 *
 * 비밀번호 · 강제 변경 · 세션 끊기 · 이력(`PASSWORD_RESET`)이 한 트랜잭션이다(절대 규칙 6). 수행자는 비어 있고
 * 라벨에 "서버 명령" 이라 적는다. **비밀번호와 해시는 이력에도 로그에도 넣지 않는다**(절대 규칙 9).
 * 라벨의 계정은 그 사람 이름, 사람과 이어지지 않은 계정이면 로그인 아이디다(03-decisions 13-159 ④) — 앱 로그에는 적지 않는다.
 */
export async function resetPasswordFromShell(email: string): Promise<PasswordResetResult> {
  const user = await prisma.user.findFirst({
    where: { email: sameText(email.trim()) },
    select: { id: true, mustChangePassword: true },
  })
  if (!user) return { result: 'NO_USER' }
  if ((await prisma.loginLock.count({ where: { userId: user.id } })) > 0) return { result: 'LOCKED' }
  const credential = await prisma.account.findFirst({
    where: { userId: user.id, providerId: 'credential' },
    select: { id: true },
  })
  if (!credential) return { result: 'NO_PASSWORD' }

  const password = randomBytes(TEMP_PASSWORD_BYTES).toString('base64url')
  const hash = await hashPassword(password)
  await prisma.$transaction(async (tx) => {
    await tx.account.update({ where: { id: credential.id }, data: { password: hash } })
    await tx.user.update({ where: { id: user.id }, data: { mustChangePassword: true } })
    const ended = await tx.session.deleteMany({ where: { userId: user.id } })
    await writeSystemChangeLog(tx, {
      entity: 'user', entityId: user.id, type: 'PASSWORD_RESET',
      label: `임시 비밀번호 발급 — 서버 명령(${await loginWordOf(tx, user.id)})`,
      action: 'UPDATE',
      before: { mustChangePassword: user.mustChangePassword },
      after: { mustChangePassword: true, sessionsEnded: ended.count },
    })
  })
  return { result: 'RESET', password }
}

