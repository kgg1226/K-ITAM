// 개인정보 접속기록(02-data-model `pi_access_log`, 03-flows 36, 03-decisions 13-289 · 리뷰 R-243).
// core 의 기록 표다 — 임직원 목록 · 상세(directory)와 즉시 내보내기(evidence)가 이 창구로 남기고, 기록 묶음의 탭이 읽는다.
// `person` 표는 directory 의 것이지만 탭의 대상 칸에 이름만 읽는다(core/app/person/same-name.ts 와 같은 자리 — 절대 규칙 4).
import type { Prisma } from '@prisma/client'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canSeeLoginLog } from '@/core/domain/auth/policy'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { kstDayRange, kstDayStart, kstToday, shiftDayYears } from '@/core/domain/day'
import {
  PI_LIST_LIMIT, PI_REOPEN_MS, piActionOf, piReasonProblem, piScope,
  type PiAccessKind, type PiExportReason,
} from '@/core/domain/pi-access'
import { common } from '@/core/locales/ko'
import { prisma } from '@/core/infra/db'
import { errFields, log } from '@/core/infra/log'
import { actorNameLabeler, listAccountNames } from '@/core/app/account/names'
import { purgeLogBefore, writeSystemChangeLog } from '@/core/app/record/change-log'

const t = common.piAccess

/**
 * 열람 한 줄을 남긴다 — 임직원 목록(`PEOPLE_LIST`, 범위 글) · 상세(`PERSON_DETAIL`, 사람 하나).
 *
 * - 같은 접속자가 같은 대상(같은 사람 · 같은 범위)을 10분 안에 다시 열면 남기지 않는다(03-flows 36 "다시 열기") — 줄을 고치지 않는다.
 * - **기록에 실패해도 던지지 않는다** — 화면은 그린다. 애플리케이션 로그에는 오류 종류만(이름 · 범위 글 없음, 절대 규칙 9).
 * - 화면을 다 읽은 뒤에 부른다 — 404 인 상세는 남기지 않는다.
 */
export async function recordPiView(
  ctx: Ctx,
  input: { kind: Exclude<PiAccessKind, 'EXPORT'>; personId?: string | null; scope?: string | null },
  now: Date = new Date(),
): Promise<void> {
  try {
    const personId = input.kind === 'PERSON_DETAIL' ? input.personId ?? null : null
    const scope = input.kind === 'PEOPLE_LIST' ? piScope(input.scope || t.all) : null
    if (input.kind === 'PERSON_DETAIL' && !personId) return
    const recent = await prisma.piAccessLog.findFirst({
      where: { userId: ctx.userId, kind: input.kind, personId, scope, at: { gt: new Date(now.getTime() - PI_REOPEN_MS) } },
      select: { id: true },
    })
    if (recent) return
    await prisma.piAccessLog.create({ data: { userId: ctx.userId, kind: input.kind, personId, scope, at: now } })
  } catch (e) {
    log.error({ kind: 'PI_ACCESS_VIEW', ...errFields(e) }, '개인정보 접속기록을 남기지 못했다')
  }
}

/**
 * 가림 끈 즉시 내보내기의 사유를 판정한다 — 틀리면 `Invalid`(400). 즉시 내보내기가 파일을 만들기 **전에** 부른다.
 */
export function requirePiReason(input: { reason?: string | null; memo?: string | null } | null | undefined): { reason: PiExportReason; memo: string | null } {
  const problem = piReasonProblem(input)
  if (problem === 'missing') throw new Invalid(t.reasonMissing)
  if (problem === 'memo') throw new Invalid(t.memoMissing)
  if (problem === 'long') throw new Invalid(t.memoLong)
  const memo = (input!.memo ?? '').trim()
  return { reason: input!.reason as PiExportReason, memo: memo === '' ? null : memo }
}

/**
 * 가림 끈 내보내기 한 줄 — 즉시 내보내기의 `EXPORT_GENERATED` 와 **같은 트랜잭션**(03-flows 36 "내보내기"). 실패하면 그 트랜잭션이 깨지고
 * 파일도 나가지 않는다.
 */
export async function writePiExport(
  tx: Prisma.TransactionClient,
  ctx: Ctx,
  input: { scope: string; reason: PiExportReason; memo: string | null; changeLogId: string },
  now: Date = new Date(),
): Promise<void> {
  await tx.piAccessLog.create({
    data: {
      userId: ctx.userId, kind: 'EXPORT', scope: piScope(input.scope), reason: input.reason, memo: input.memo,
      changeLogId: input.changeLogId, at: now,
    },
  })
}

export type PiAccessRowDto = {
  id: string
  at: string
  actor: string
  /** 그릴 대상 글 — "이름 · 임직원 상세" · "임직원 목록 · 범위" · "대상 글 · 가림 끔" */
  target: string
  action: 'VIEW' | 'EXPORT'
  /** 내보내기만 — "심사 제출" · "기타 · 메모" */
  reason: string | null
}

export type PiAccessListDto = {
  rows: PiAccessRowDto[]
  /** 접속자 선택 칸 — 지금 남아 있는 기록의 접속자(1년) */
  actors: { id: string; name: string }[]
}

/**
 * 탭의 목록 — 최근 200줄. 로그인 이력 조회 권한(`canSeeLoginLog`)이 없으면 `Forbidden`(화면은 404 로 바꾼다).
 * 대상 칸의 이름은 그릴 때 임직원 원장에서 읽는다 — 파기한 사람은 가린 이름이 그대로 나온다(03-flows 18).
 */
export async function listPiAccess(
  ctx: Ctx,
  f: { from?: string | null; to?: string | null; actorId?: string | null } = {},
): Promise<PiAccessListDto> {
  if (!canSeeLoginLog(ctx)) throw new Forbidden()
  const range = kstDayRange(f.from, f.to)
  const where: Prisma.PiAccessLogWhereInput = {
    ...(range ? { at: range } : {}),
    ...(f.actorId ? { userId: f.actorId } : {}),
  }
  const [rows, actorIds] = await Promise.all([
    prisma.piAccessLog.findMany({ where, orderBy: [{ at: 'desc' }, { id: 'desc' }], take: PI_LIST_LIMIT }),
    prisma.piAccessLog.findMany({ distinct: ['userId'], select: { userId: true } }),
  ])
  const personIds = [...new Set(rows.map((r) => r.personId).filter((x): x is string => Boolean(x)))]
  const [people, actor, names] = await Promise.all([
    personIds.length ? prisma.person.findMany({ where: { id: { in: personIds } }, select: { id: true, name: true } }) : [],
    actorNameLabeler(rows.map((r) => r.userId)),
    listAccountNames(actorIds.map((a) => a.userId)),
  ])
  const nameOf = new Map(people.map((p) => [p.id, p.name]))
  const targetOf = (r: (typeof rows)[number]): string => {
    if (r.kind === 'PERSON_DETAIL') return `${(r.personId && nameOf.get(r.personId)) || '—'} · ${t.detail}`
    if (r.kind === 'PEOPLE_LIST') return `${t.list} · ${r.scope ?? t.all}`
    return `${r.scope ?? ''} · ${t.unmasked}`
  }
  return {
    rows: rows.map((r) => ({
      id: r.id,
      at: r.at.toISOString(),
      actor: actor(r.userId),
      target: targetOf(r),
      action: piActionOf(r.kind),
      reason: r.reason ? [t.reason[r.reason], r.memo].filter(Boolean).join(' · ') : null,
    })),
    actors: [...names].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name, 'ko')),
  }
}

/** 보관 기간(02-data-model "보관 1년", 05-operations "보관 기간 정리 작업") — 정리 함수의 기간과 같다 */
const PI_ACCESS_RETAIN_YEARS = 1

/**
 * 보관 기간 정리 — 1년이 지난 개인정보 접속기록을 한 번에 지우고 `change_log` `PI_ACCESS_PURGE` 한 줄을 남긴다. 지울 것이 없으면 남기지 않는다.
 * 앱 역할은 기록 표를 지울 수 없다 — 소유 역할의 정리 함수로만(13-268).
 */
export async function purgePiAccess(now: Date = new Date()): Promise<{ deleted: number; before: string }> {
  const before = shiftDayYears(kstToday(now), -PI_ACCESS_RETAIN_YEARS)
  const deleted = await prisma.$transaction(async (tx) => {
    const n = await purgeLogBefore(tx, 'pi_access_log', kstDayStart(before))
    if (n === 0) return 0
    await writeSystemChangeLog(tx, {
      entity: 'pi_access_log', entityId: before, type: 'PI_ACCESS_PURGE',
      label: `개인정보 접속기록 ${n}건 삭제 — ${before} 이전(보관 ${PI_ACCESS_RETAIN_YEARS}년)`,
      action: 'DELETE', before: { count: n, before },
    })
    return n
  })
  return { deleted, before }
}
