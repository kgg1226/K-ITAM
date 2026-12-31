// 관리 책임자 지정 · 이관의 권한 기록(02-data-model permission_change `MANAGER`, 03-flows 21 "관리 책임자 지정과 이관 확인").
// 객체를 가진 모듈(account · lifecycle)이 **자기 트랜잭션 안에서** 부른다 — permission_change 는 core 의 표라 모듈이 직접
// 쓰지 않는다. 지정할 수 있는 사람인지(로그인 계정이 이어진 재직 · 휴직자 — 05-questions U5-1 (다))도 여기서 본다.

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Invalid } from '@/core/domain/errors'
import { kstStamp } from '@/core/domain/day'
import { showDate } from '@/core/ui/date'
import { listAccountNames } from '@/core/app/account/names'
import { notify, resolveNotices } from '@/core/app/notify'
import { sameNameSubs } from '@/core/app/person/same-name'
import { withPersonSub } from '@/core/domain/person-sub'
import { linkedUsersByPerson, type Db } from './perms'

/**
 * 지정 요청 · 이관 확인 · 거절 · 취소(03-decisions 8-3) · 바로 지정(`ASSIGN` — 임직원과 연결되지 않은 최고 관리자가 공용 계정을 만들 때,
 * 03-flows 21 "공용 계정을 만들 때"). 기록의 `after.step` 에 화면의 말로 남는다.
 */
export type ManagerStep = 'REQUEST' | 'ACCEPT' | 'REJECT' | 'CANCEL' | 'ASSIGN'
export const MANAGER_STEP_LABEL: Record<ManagerStep, string> = { REQUEST: '요청', ACCEPT: '확인', REJECT: '거절', CANCEL: '취소', ASSIGN: '지정' }

/** 관리 책임자를 두는 객체(04-architecture `ManagedItem` 과 같은 이름). */
export type ManagedObject = 'software' | 'asset' | 'shared'

/** 받는 사람이 퇴사해 이관 대기를 자동으로 거둘 때의 사유(03-flows 21, 단계 U-8b) */
export const REASON_RECEIVER_LEFT = '받는 사람 퇴사'

/** 관리 책임자 지정 사유 · 거절 사유의 최대 길이 — 권한 변경 사유와 같다. */
export const MANAGER_REASON_MAX = 200

export function managerReasonOf(raw: string | null | undefined, fallback?: string): string {
  const v = raw?.trim() ?? ''
  if (!v && fallback) return fallback
  if (!v) throw new Invalid('사유를 입력해야 합니다.')
  if (v.length > MANAGER_REASON_MAX) throw new Invalid(`사유는 ${MANAGER_REASON_MAX}자까지입니다.`)
  return v
}

/**
 * 관리 책임자로 지정할 수 있는 사람인가 — **로그인 계정이 이어진 재직 · 휴직자**(05-questions U5-1 (다)).
 * 계정이 없으면 판정(`ctx.personId`)이 늘 거짓이라 맡을 수 없고, 알림도 받지 못한다.
 */
export async function assertManagerCandidate(db: Db, personId: string): Promise<void> {
  if (!(await linkedUsersByPerson(db, [personId])).has(personId)) {
    throw new Conflict('로그인 계정이 연결되지 않았거나 재직 중이 아닌 사람은 관리 책임자로 지정할 수 없습니다.')
  }
}

/** 관리 책임자로 고를 수 있는 사람의 id — 로그인 계정이 이어진 재직 · 휴직자 전부. 화면의 고르기 목록이 쓴다. */
export async function listManagerCandidateIds(db: Db = prisma): Promise<Set<string>> {
  return new Set((await linkedUsersByPerson(db)).keys())
}

/**
 * `permission_change(MANAGER)` 한 줄. 전 · 후에 객체 종류 · id · 이름과 관리 책임자 · 이관 대기를, 후에는 단계를 함께
 * 적는다(02-data-model). 확인 · 거절은 받는 사람이 하므로 `changedBy` 가 그 사람이다. 사유는 비울 수 없다(CHECK).
 * `system` — 스케줄 작업이 한 일(받는 사람 퇴사로 대기를 거둠, 단계 U-8b). `changedBy` 를 비우고 `source = SYSTEM` 으로 남긴다 —
 * 시스템 ctx 의 userId 를 수행자로 적지 않는다(`SYSTEM_CTX`).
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
    system?: boolean
  },
): Promise<void> {
  const base = { object: input.object, id: input.id, label: input.label }
  // 이관 대기가 끝났다(확인 · 거절 · 취소, 또는 새 지정이 대기를 바꿨다) — 그 대상의 이관 요청 알림을 같은 트랜잭션에서
  // 처리 완료로(03-decisions 13-28). 세 모듈(소프트웨어 · 공용 계정 · 자산)이 모두 이 한 곳을 지난다.
  if (input.before.pendingId !== null) await resolveNotices(tx, 'MANAGER_TRANSFER', input.id)
  await tx.permissionChange.create({
    data: {
      kind: 'MANAGER',
      reason: input.reason,
      changedBy: input.system ? null : ctx.userId,
      source: input.system ? 'SYSTEM' : 'USER',
      before: { ...base, ...input.before },
      after: { ...base, ...input.after, step: MANAGER_STEP_LABEL[input.step] },
    },
  })
}

/**
 * 대기 중인 지정의 사유 — 객체마다 **가장 최근의** `permission_change(MANAGER · 요청)` 한 줄의 사유(리뷰 R-76 나).
 * 대기 칸은 요청이 채우고 확인 · 거절 · 취소가 비우며, 새 지정은 새 요청 줄을 남기므로 대기 칸이 찬 동안에는 가장 최근 요청이
 * 그 칸을 채운 것이다. 객체를 가진 모듈이 사유의 뜻(예: 공용 계정을 만들며 고른 것)을 가른다 — 여기는 사유를 돌려줄 뿐이다.
 * 사유 원문은 화면으로 보내지 않는다 — 부른 쪽이 필요한 판정만 dto 에 싣는다.
 */
export async function latestRequestReasons(object: ManagedObject, ids: string[], db: Db = prisma): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  if (ids.length === 0) return out
  const rows = await db.permissionChange.findMany({
    where: {
      kind: 'MANAGER',
      AND: [
        { after: { path: ['object'], equals: object } },
        { after: { path: ['step'], equals: MANAGER_STEP_LABEL.REQUEST } },
        { OR: ids.map((id) => ({ after: { path: ['id'], equals: id } })) },
      ],
    },
    orderBy: { at: 'desc' },
    select: { after: true, reason: true },
  })
  for (const r of rows) {
    const id = (r.after as { id?: unknown }).id
    if (typeof id === 'string' && !out.has(id)) out.set(id, r.reason)
  }
  return out
}

/**
 * 보고 알림의 대상 — 객체를 가진 모듈이 준다. `href` 는 그 객체 화면의 앱 안 경로(03-decisions 13-29 — 소프트웨어
 * `/software/{id}` · 공용 계정 `/accounts/shared` · 자산 `/assets/{id}`).
 */
export type ManagerTarget = { id: string; label: string; href: string }

/**
 * 알림 본문의 수행자 — 로그인 계정 이름. 이어진 임직원(`ctx.personId`)이 같은 이름이면 "이름 (조직 · 직책)"(03-flows 17 "본문의 사람
 * 이름", 리뷰 R-57). 보낸 사람(수행자)의 눈으로 센다 — 화면과 같은 판정. 이어진 임직원이 없는 계정은 이름만. 보낸 글은 고치지 않는다.
 */
export async function actorText(ctx: Ctx): Promise<string> {
  const [names, subs] = await Promise.all([listAccountNames([ctx.userId]), sameNameSubs(ctx, [ctx.personId])])
  const name = names.get(ctx.userId)
  if (!name) return '알 수 없음'
  return withPersonSub(name, ctx.personId ? subs.get(ctx.personId) : null)
}

/**
 * 관리 책임자가 처리한 일을 최고 관리자 전원에게 알린다(`MANAGER_ACTION`, 03-flows 21 "보고"). **건마다** 한 건 —
 * 누가 · 무엇을 · 언제 · 어떤 경로로. 자기 요청을 처리했으면 그 사실과 사유를 함께 적는다(03-decisions 8-4).
 * 객체를 가진 모듈이 **커밋 뒤에** 부른다 — 알림 실패가 처리를 되돌리지 않게. 소프트웨어 · 하드웨어 자산 · 공용 계정이
 * 같은 모양으로 보고한다(단계 U-5 · U-5b).
 */
export async function reportManagerAction(
  ctx: Ctx, target: ManagerTarget, what: string, path: string, self?: { note: string },
): Promise<void> {
  const actor = await actorText(ctx)
  await notify({
    kind: 'MANAGER_ACTION',
    href: target.href,
    title: `관리 책임자 처리 — ${target.label}`,
    body: [
      `${actor} 님이 관리 책임자로서 ${what}.`,
      `시각: ${showDate(kstStamp(new Date()))}`,
      `경로: ${path}`,
      ...(self ? [`자기 요청 처리 — 사유: ${self.note}`] : []),
    ].join('\n'),
    targetId: target.id,
  })
}

/** 관리 책임 이관 거절을 최고 관리자 전원에게 알린다(03-flows 21 "거절"). 커밋 뒤에 부른다. */
export async function reportManagerReject(ctx: Ctx, target: ManagerTarget, note: string): Promise<void> {
  const actor = await actorText(ctx)
  await notify({
    kind: 'MANAGER_ACTION',
    href: target.href,
    title: `관리 책임 이관 거절 — ${target.label}`,
    body: `${actor} 님이 ${target.label} 의 관리 책임 이관을 거절했습니다. 사유: ${note}\n시각: ${showDate(kstStamp(new Date()))}`,
    targetId: target.id,
  })
}

/**
 * 받는 사람이 퇴사해 이관 대기를 자동으로 거두었다고 최고 관리자 전원에게 알린다(`MANAGER_ACTION`, 03-flows 21, 단계 U-8b).
 * 대기 칸을 가진 모듈의 스케줄 작업이 **커밋 뒤에** 부른다. 지금 관리 책임자는 그대로다.
 */
export async function reportManagerAutoCancel(target: ManagerTarget): Promise<void> {
  await notify({
    kind: 'MANAGER_ACTION',
    href: target.href,
    title: `이관 대기 자동 취소 — ${target.label} · 받는 사람 퇴사`,
    body: `${target.label} 의 관리 책임 이관을 기다리던 받는 사람이 퇴사해 대기를 취소했습니다. 지금 관리 책임자는 그대로입니다. ` +
      `다시 지정하려면 객체 화면의 "관리 책임자 · 변경" 을 쓰십시오.\n시각: ${showDate(kstStamp(new Date()))}`,
    targetId: target.id,
  })
}
