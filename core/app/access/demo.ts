// 검증 환경의 시연 계정 만들기 · 되돌리기(03-decisions 13-76, 05-operations "검증 환경 — 예외 시연 계정").
// prisma/seed.ts 가 배포마다 부른다. **이력은 시드가 같은 트랜잭션에서 쓴다** — 시드 기록(수행자 "시스템(초기 자료)")을
// 쓰는 곳은 seed.ts 하나다(03-decisions 13-26, tests/arch/change-words.test.ts). 이 함수는 바꾸고, 무엇을 바꿨는지 돌려준다.
//
// 이메일 · 비밀번호는 받기만 하고 돌려주지도 적지도 않는다(절대 규칙 9). 해시는 부르는 쪽이 트랜잭션 밖에서 만든다 — scrypt 가 느리다.

import { randomUUID } from 'node:crypto'
import type { Prisma } from '@prisma/client'
import { sameText } from '@/core/infra/text-match'

type Tx = Prisma.TransactionClient

/** 시연 계정의 이름 — 시연 상대가 바꾼 것이 변경 이력의 수행자 칸에 "시연 계정" 으로 보인다(05-operations). */
export const DEMO_ACCOUNT_NAME = '시연 계정'

export type DemoResetResult = {
  userId: string
  /** 이번에 만들었다(없던 계정) */
  created: boolean
  /** 되돌리기 전의 역할 · 바꾸라는 표시. 만들었으면 `null` */
  before: { role: string; mustChangePassword: boolean } | null
  /** 풀어 준 로그인 막음의 사유(`PERSON_LEFT` · `DEFAULT_ACCOUNT`). 없었으면 `null` */
  unlocked: string | null
  /** 풀어 준 IP 자동 차단 — 이 계정으로 걸린(`block.userId`) 살아 있는 것 */
  releasedBlocks: string[]
}

/**
 * 시연 계정을 만들거나, 이미 있으면 **환경변수의 비밀번호로 되돌리고 막음 · 차단을 푼다**. 역할은 최고 관리자, 바꾸라는 표시는 끈다 —
 * 켜 두면 첫 시연 상대가 바꾼 값으로 다른 상대가 들어올 수 없다. 두 번 불러도 계정은 하나다(이메일은 대소문자를 가리지 않는다).
 */
export async function resetDemoAccountTx(
  tx: Tx,
  input: { email: string; passwordHash: string },
): Promise<DemoResetResult> {
  const email = input.email.trim().toLowerCase()
  const found = await tx.user.findFirst({
    where: { email: sameText(email) },
    select: { id: true, role: true, mustChangePassword: true },
  })

  if (!found) {
    const userId = randomUUID()
    await tx.user.create({
      data: { id: userId, name: DEMO_ACCOUNT_NAME, email, emailVerified: false, role: 'SUPERADMIN', mustChangePassword: false },
    })
    await tx.account.create({
      data: { id: randomUUID(), accountId: userId, providerId: 'credential', userId, password: input.passwordHash },
    })
    return { userId, created: true, before: null, unlocked: null, releasedBlocks: [] }
  }

  const userId = found.id
  await tx.user.update({ where: { id: userId }, data: { role: 'SUPERADMIN', mustChangePassword: false } })
  const credential = await tx.account.findFirst({ where: { userId, providerId: 'credential' }, select: { id: true } })
  if (credential) await tx.account.update({ where: { id: credential.id }, data: { password: input.passwordHash } })
  else await tx.account.create({ data: { id: randomUUID(), accountId: userId, providerId: 'credential', userId, password: input.passwordHash } })

  const lock = await tx.loginLock.findUnique({ where: { userId }, select: { reason: true } })
  if (lock) await tx.loginLock.delete({ where: { userId } })

  const blocks = await tx.block.findMany({ where: { userId, releasedAt: null }, select: { id: true } })
  for (const b of blocks) {
    await tx.block.update({ where: { id: b.id }, data: { releasedAt: new Date(), releasedBy: null, version: { increment: 1 } } })
  }

  return {
    userId,
    created: false,
    before: { role: found.role, mustChangePassword: found.mustChangePassword },
    unlocked: lock?.reason ?? null,
    releasedBlocks: blocks.map((b) => b.id),
  }
}
