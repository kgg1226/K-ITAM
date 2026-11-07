// 자산 밖의 모든 변경을 남긴다. 자산 자체는 asset_event 에 남는다.
// 쓰기는 반드시 호출한 service 의 트랜잭션 안에서 일어나야 한다 — 절대 규칙 6.
import { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canReadChangeLog } from '@/core/domain/auth/policy'
import { Forbidden } from '@/core/domain/errors'

export type ChangeAction = 'CREATE' | 'UPDATE' | 'DELETE'

export type ChangeLogInput = {
  entity: string
  entityId: string
  /** docs/design/03-flows.md 의 목록에서만 고른다. */
  type: string
  /** 목록에 보여줄 최소 식별 정보. 자산번호, 분류 이름(코드) 등. */
  label: string | null
  action: ChangeAction
  before?: unknown
  after?: unknown
  source?: 'ui' | 'csv' | 'api' | 'system'
}

/** 목록용 — 전후 값을 담지 않는다. */
export type ChangeRowDto = {
  id: string
  at: string
  type: string
  entity: string
  label: string | null
  action: ChangeAction
  actorId: string | null
  source: string
  hasDetail: boolean
}

/** 상세용 — 전후 값을 담는다. */
export type ChangeDetailDto = ChangeRowDto & {
  entityId: string
  before: unknown
  after: unknown
}

/** Date 가 섞인 Prisma 행을 Json 칸에 그대로 넣을 수 없다. 한 번 직렬화해 넣는다. */
function toJson(v: unknown): Prisma.InputJsonValue | typeof Prisma.DbNull {
  if (v === undefined || v === null) return Prisma.DbNull
  return JSON.parse(JSON.stringify(v)) as Prisma.InputJsonValue
}

export async function writeChangeLog(
  tx: Prisma.TransactionClient,
  ctx: Ctx,
  input: ChangeLogInput,
): Promise<void> {
  await tx.changeLog.create({
    data: {
      entity: input.entity,
      entityId: input.entityId,
      type: input.type,
      label: input.label,
      action: input.action,
      before: toJson(input.before),
      after: toJson(input.after),
      actorId: ctx.userId,
      source: input.source ?? 'ui',
    },
  })
}

/**
 * 사람이 누른 것이 아닌 변경 — IP 유예 만료 자동 원복, SSH 복구 스크립트. 수행자가 없고
 * `source` 가 `system` 이다. **누가 언제 보호를 풀었는지 모르는 상태를 남기지 않는다**(03-flows 2).
 */
export async function writeSystemChangeLog(
  tx: Prisma.TransactionClient,
  input: Omit<ChangeLogInput, 'source'>,
): Promise<void> {
  await tx.changeLog.create({
    data: {
      entity: input.entity,
      entityId: input.entityId,
      type: input.type,
      label: input.label,
      action: input.action,
      before: toJson(input.before),
      after: toJson(input.after),
      actorId: null,
      source: 'system',
    },
  })
}

export type ChangeFilter = {
  entity?: string
  actorId?: string
  from?: string
  to?: string
  limit?: number
}

function where(f: ChangeFilter): Prisma.ChangeLogWhereInput {
  return {
    ...(f.entity ? { entity: f.entity } : {}),
    ...(f.actorId ? { actorId: f.actorId } : {}),
    ...(f.from || f.to
      ? {
          at: {
            ...(f.from ? { gte: new Date(f.from) } : {}),
            ...(f.to ? { lte: new Date(`${f.to}T23:59:59.999Z`) } : {}),
          },
        }
      : {}),
  }
}

/** 목록. 전후 값은 담지 않는다 — 목록에서 jsonb 를 눈으로 비교하게 만들지 않는다. */
export async function listChanges(ctx: Ctx, f: ChangeFilter = {}): Promise<ChangeRowDto[]> {
  if (!canReadChangeLog(ctx)) throw new Forbidden()
  const rows = await prisma.changeLog.findMany({
    where: where(f),
    orderBy: { at: 'desc' },
    take: Math.min(f.limit ?? 100, 500),
  })
  return rows.map((r) => ({
    id: r.id,
    at: r.at.toISOString(),
    type: r.type,
    entity: r.entity,
    label: r.label,
    action: r.action as ChangeAction,
    actorId: r.actorId,
    source: r.source,
    hasDetail: r.before !== null || r.after !== null,
  }))
}

/** 상세 한 건. 관리자가 펼쳤을 때만 전후 값을 준다. */
export async function getChange(ctx: Ctx, id: string): Promise<ChangeDetailDto | null> {
  if (!canReadChangeLog(ctx)) throw new Forbidden()
  const r = await prisma.changeLog.findUnique({ where: { id } })
  if (!r) return null
  return {
    id: r.id,
    at: r.at.toISOString(),
    type: r.type,
    entity: r.entity,
    entityId: r.entityId,
    label: r.label,
    action: r.action as ChangeAction,
    actorId: r.actorId,
    source: r.source,
    hasDetail: r.before !== null || r.after !== null,
    before: r.before,
    after: r.after,
  }
}

const CSV_HEADER = ['일자', '이벤트', '대상 종류', '대상', '동작', '수행자', '경로', '변경 전', '변경 후']

/** 엑셀이 쉼표·줄바꿈·따옴표를 깨뜨리지 않게 감싼다. */
function cell(v: unknown): string {
  const s = v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v)
  return `"${s.replace(/"/g, '""')}"`
}

/** 내보내기는 전후 값까지 모두 담는다 — 화면과 달리 여기서 다 본다. */
export async function exportChangesCsv(ctx: Ctx, f: ChangeFilter = {}): Promise<string> {
  if (!canReadChangeLog(ctx)) throw new Forbidden()
  const rows = await prisma.changeLog.findMany({
    where: where(f),
    orderBy: { at: 'desc' },
    take: 50_000,
  })
  const lines = [CSV_HEADER.join(',')]
  for (const r of rows) {
    lines.push([
      cell(r.at.toISOString()), cell(r.type), cell(r.entity), cell(r.label),
      cell(r.action), cell(r.actorId), cell(r.source), cell(r.before), cell(r.after),
    ].join(','))
  }
  // 엑셀이 UTF-8 로 읽도록 BOM 을 붙인다.
  return '﻿' + lines.join('\r\n') + '\r\n'
}
