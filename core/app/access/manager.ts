// 관리 책임자 지정 · 이관의 권한 기록(02-data-model permission_change `MANAGER`, 03-flows 21 "관리 책임자 지정과 이관 확인").
// 객체를 가진 모듈(account · lifecycle)이 **자기 트랜잭션 안에서** 부른다 — permission_change 는 core 의 표라 모듈이 직접
// 쓰지 않는다. 지정할 수 있는 사람인지(로그인 계정이 이어진 재직 · 휴직자 — 05-questions U5-1 (다))도 여기서 본다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid } from '@/core/domain/errors'
import { linkedUsersByPerson, type Db } from './perms'

/** 지정 요청 · 이관 확인 · 거절 · 취소(03-decisions 8-3). 기록의 `after.step` 에 화면의 말로 남는다. */
export type ManagerStep = 'REQUEST' | 'ACCEPT' | 'REJECT' | 'CANCEL'
export const MANAGER_STEP_LABEL: Record<ManagerStep, string> = { REQUEST: '요청', ACCEPT: '확인', REJECT: '거절', CANCEL: '취소' }

/** 관리 책임자를 두는 객체(04-architecture `ManagedItem` 과 같은 이름). */
export type ManagedObject = 'software' | 'asset' | 'shared'

/** 관리 책임자 지정 사유 · 거절 사유의 최대 길이 — 권한 변경 사유와 같다. */
export const MANAGER_REASON_MAX = 200

export function managerReasonOf(raw: string | null | undefined, fallback?: string): string {
  const v = raw?.trim() ?? ''
  if (!v && fallback) return fallback
  if (!v) throw new Invalid('사유를 적어야 합니다.')
  if (v.length > MANAGER_REASON_MAX) throw new Invalid(`사유는 ${MANAGER_REASON_MAX}자까지입니다.`)
  return v
}

/**
 * 관리 책임자로 지정할 수 있는 사람인가 — **로그인 계정이 이어진 재직 · 휴직자**(05-questions U5-1 (다)).
 * 계정이 없으면 판정(`ctx.personId`)이 늘 거짓이라 맡을 수 없고, 알림도 받지 못한다.
 */
export async function assertManagerCandidate(db: Db, personId: string): Promise<void> {
  if (!(await linkedUsersByPerson(db, [personId])).has(personId)) {
    throw new Conflict('로그인 계정이 이어지지 않았거나 재직 중이 아닌 사람은 관리 책임자로 지정할 수 없습니다.')
  }
}

/** 관리 책임자로 고를 수 있는 사람의 id — 로그인 계정이 이어진 재직 · 휴직자 전부. 화면의 고르기 목록이 쓴다. */
export async function listManagerCandidateIds(db: Db = prisma): Promise<Set<string>> {
  return new Set((await linkedUsersByPerson(db)).keys())
}

/**
 * `permission_change(MANAGER)` 한 줄. 전 · 후에 객체 종류 · id · 이름과 관리 책임자 · 이관 대기를, 후에는 단계를 함께
 * 적는다(02-data-model). 확인 · 거절은 받는 사람이 하므로 `changedBy` 가 그 사람이다. 사유는 비울 수 없다(CHECK).
 */
export async function recordManagerChange(
  tx: Prisma.TransactionClient,
  ctx: Ctx,
  input: {
    object: ManagedObject
    id: string
    label: string
    step: ManagerStep
    before: { managerId: string | null; pendingId: string | null }
    after: { managerId: string | null; pendingId: string | null }
    reason: string
  },
): Promise<void> {
  const base = { object: input.object, id: input.id, label: input.label }
  await tx.permissionChange.create({
    data: {
      kind: 'MANAGER',
      reason: input.reason,
      changedBy: ctx.userId,
      before: { ...base, ...input.before },
      after: { ...base, ...input.after, step: MANAGER_STEP_LABEL[input.step] },
    },
  })
}
