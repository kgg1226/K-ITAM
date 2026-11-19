// CSV 가져오기와 되돌리기(03-flows 14). 층 2.
//
// 원본은 FileStore(지금은 DB, 나중에 S3)에 두고, 묶음·충돌은 이 모듈의 표다. 자산은 직접 고치지
// 않는다 — 읽기는 lifecycle.reads, 쓰기는 core/app/asset/import 가 연 트랜잭션 위에서 한다.
// 미리보기와 적용은 같은 계획(planRows)을 쓰고, **적용할 때 다시 계산한다** — 그 사이 원장이
// 바뀌었을 수 있다.

import { prisma } from '@/core/infra/db'
import { reposIn } from '@/core/infra/prisma/asset-repo'
import { fileStore } from '@/core/infra/file-store'
import type { Ctx } from '@/core/domain/auth/ctx'
import { canDisposeAsset, canImportAssets, canRevertImport } from '@/core/domain/auth/policy'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { CsvError, parseCsv } from '@/core/domain/csv/parse'
import { kstStamp } from '@/core/domain/day'
import { writeChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import {
  planImportRevert, registerImported, revertDeadline, revertImported, transitionImported, updateImported,
  type ImportTransition,
} from '@/core/app/asset/import'
import { listAssetBriefs, listAssetsByKeys, type ImportAssetDto } from '@/modules/lifecycle/reads'
import { findLeafClassByCode, getClassCode, validateAttrs } from '@/modules/classification/reads'
import { findPersonByEmail, getAssignTarget } from '@/modules/directory/reads'
import type { ImportBatchDto, ImportPreviewDto, PreviewRowDto, RevertPlanDto } from './dto'
import {
  applyValues, dayError, matchRow, planTransition, readHeader, readOpStatus, readRow,
  type Descriptive, type Header, type RowValues,
} from './rules'
import { ko } from './locales/ko'

/** 파일 크기와 행 수 상한(03-flows 14). */
export const MAX_BYTES = 1_000_000
export const MAX_ROWS = 2_000

function requireImport(ctx: Ctx) {
  if (!canImportAssets(ctx)) throw new NotFound()
}

// ── 원본 ────────────────────────────────────────────────

const keyOf = (batchId: string) => `imports/${batchId}.csv`

function decode(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes)
  } catch {
    throw new Invalid('UTF-8 로 저장한 CSV 만 받습니다. 엑셀이면 "CSV UTF-8" 로 저장하십시오.')
  }
}

function readCsv(text: string): { header: Header; rows: RowValues[] } {
  let table: string[][]
  try {
    table = parseCsv(text)
  } catch (e) {
    if (e instanceof CsvError) throw new Invalid(e.message)
    throw e
  }
  if (table.length < 2) throw new Invalid('머리글과 데이터가 한 줄 이상 있어야 합니다.')
  if (table.length - 1 > MAX_ROWS) throw new Invalid('2,000행까지 받습니다. 파일을 나눠 올리십시오.')
  const header = readHeader(table[0]!)
  if ('error' in header) throw new Invalid(header.error)
  return { header, rows: table.slice(1).map((cells) => readRow(header, cells)) }
}

async function loadCsv(fileKey: string | null) {
  const bytes = fileKey ? await fileStore().get(fileKey) : null
  if (!bytes) throw new Conflict('원본이 보관 기간(1개월)이 지나 지워졌습니다. 다시 올리십시오.')
  return readCsv(decode(bytes))
}

// ── 계획 — 미리보기와 적용이 같은 것을 쓴다 ───────────────

type Planned = PreviewRowDto & {
  /** 적용에 쓸 값. 화면에는 내려가지 않는다(dto 에 없음). */
  apply?: {
    assetId: string | null
    version: number | null
    assetNo: string | null
    classCode: string | null
    fields: Descriptive
    fieldsChanged: boolean
    transition: ImportTransition | null
  }
}

const EMPTY: Descriptive = {
  name: '', serial: null, classId: null, attrs: {}, model: null,
  osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
}

function current(a: ImportAssetDto): Descriptive {
  return {
    name: a.name, serial: a.serial, classId: a.classId, attrs: a.attrs, model: a.model,
    osProduct: a.osProduct, osRelease: a.osRelease, osEdition: a.osEdition,
    warrantyUntil: a.warrantyUntil, eolUntil: a.eolUntil,
  }
}

async function planRows(ctx: Ctx, rows: RowValues[]): Promise<Planned[]> {
  const nos = rows.map((r) => r.values.assetNo).filter((x): x is string => Boolean(x))
  const serials = rows.map((r) => r.values.serial).filter((x): x is string => Boolean(x))
  const assets = await listAssetsByKeys(ctx, nos, serials)
  const byNo = new Map(assets.map((a) => [a.assetNo, a]))
  const bySerial = new Map(assets.filter((a) => a.serial).map((a) => [a.serial!, a]))

  const classes = new Map<string, { id: string; code: string } | null>()
  const people = new Map<string, { id: string; status: string } | null>()
  const seenNo = new Map<string, number>()
  const seenSerial = new Map<string, number>()
  const out: Planned[] = []

  for (const [i, row] of rows.entries()) {
    const rowNo = i + 2 // 머리글이 1행
    const v = row.values
    const errors: string[] = []
    const base: Planned = { rowNo, kind: 'ERROR', assetNo: v.assetNo ?? null, label: v.name ?? v.assetNo ?? v.serial ?? '—', changes: [], action: null, conflict: null, errors }

    // 같은 파일 안의 겹침 — 두 행이 같은 자산을 고치면 뒤 행이 앞 행을 덮는다
    if (v.assetNo) {
      if (seenNo.has(v.assetNo)) errors.push(`${seenNo.get(v.assetNo)}행과 자산번호가 같습니다.`)
      else seenNo.set(v.assetNo, rowNo)
    }
    if (v.serial) {
      if (seenSerial.has(v.serial)) errors.push(`${seenSerial.get(v.serial)}행과 시리얼이 같습니다.`)
      else seenSerial.set(v.serial, rowNo)
    }
    for (const [label, val] of [['보증 만료일', v.warrantyUntil], ['내용연수 만료일', v.eolUntil]] as const) {
      const e = dayError(label, val)
      if (e) errors.push(e)
    }
    const opStatus = v.opStatus ? readOpStatus(v.opStatus) : undefined
    if (v.opStatus && !opStatus) errors.push(`운영 상태 "${v.opStatus}" 를 모릅니다. 사용 중 · 초기화 필요 · 재고 · 수리 중 · 폐기 중 하나로 적습니다.`)

    let classId: string | null | undefined
    if (v.classCode) {
      if (!classes.has(v.classCode)) classes.set(v.classCode, await findLeafClassByCode(ctx, v.classCode))
      const c = classes.get(v.classCode)
      if (!c) errors.push(`분류 코드 "${v.classCode}" 가 없거나 말단 분류가 아닙니다.`)
      else classId = c.id
    }
    let holderId: string | undefined
    if (v.holderEmail) {
      if (!people.has(v.holderEmail)) people.set(v.holderEmail, await findPersonByEmail(ctx, v.holderEmail))
      const p = people.get(v.holderEmail)
      if (!p) errors.push(`사용자 ${v.holderEmail} 를 임직원에서 찾지 못했습니다.`)
      else if (p.status === 'LEFT') errors.push(`사용자 ${v.holderEmail} 는 퇴사했습니다. 퇴사자에게는 배정하지 않습니다.`)
      else holderId = p.id
    }

    const found = matchRow(
      { assetNo: v.assetNo, serial: v.serial },
      v.assetNo ? byNo.get(v.assetNo) ?? null : null,
      v.serial ? bySerial.get(v.serial) ?? null : null,
    )
    if (found.kind === 'CONFLICT') {
      out.push({ ...base, kind: 'CONFLICT', conflict: found, errors: [] })
      continue
    }
    const existing = found.kind === 'MATCH' ? assets.find((a) => a.id === found.assetId)! : null
    if (!existing && !v.name) errors.push('새 자산은 이름이 있어야 합니다.')
    if (existing?.opStatus === 'DISPOSED') errors.push('폐기된 자산은 고칠 수 없습니다.')

    const cur = existing ? current(existing) : EMPTY
    const { next, changed } = applyValues(cur, v, row.attrs, classId)
    if (errors.length === 0 && next.classId && (classId !== undefined || Object.keys(row.attrs).length > 0)) {
      errors.push(...(await validateAttrs(ctx, next.classId, next.attrs)))
    }

    const plan = errors.length > 0 ? null : planTransition(
      { opStatus: existing?.opStatus ?? 'IN_STOCK', holderId: existing?.holderId ?? null },
      { opStatus: opStatus ?? undefined, holderId },
    )
    let transition: ImportTransition | null = null
    if (plan?.kind === 'ERROR') errors.push(plan.message)
    if (plan?.kind === 'ACTION') {
      if (plan.action === 'DISPOSE' && !canDisposeAsset(ctx)) errors.push('폐기는 시스템 운영자만 할 수 있습니다.')
      if (plan.action === 'ASSIGN' && existing && existing.incidentStatus !== 'NONE') errors.push('사고 상태가 있는 자산은 배정하지 않습니다.')
      transition = { action: plan.action, holderId: plan.holderId, repairTo: plan.repairTo }
      if (plan.action === 'ASSIGN' && plan.holderId && errors.length === 0) {
        transition.grade = (await getAssignTarget(ctx, plan.holderId)).grade
      }
    }
    if (errors.length > 0) { out.push(base); continue }

    const kind = !existing ? 'NEW' : changed.length > 0 || transition ? 'UPDATE' : 'UNCHANGED'
    out.push({
      ...base,
      kind,
      assetNo: existing?.assetNo ?? v.assetNo ?? null,
      label: next.name || base.label,
      changes: existing
        ? changed.map((f) => ({ field: f, oldValue: show(cur[f]), newValue: show(next[f]) }))
        : [],
      action: transition ? ko.actionLabel[transition.action] ?? transition.action : null,
      apply: {
        assetId: existing?.id ?? null,
        version: existing?.version ?? null,
        assetNo: existing ? null : (v.assetNo ?? null),
        classCode: v.classCode ?? null,
        fields: next,
        fieldsChanged: changed.length > 0,
        transition,
      },
    })
  }
  return out
}

const show = (v: unknown) => (v === null || v === undefined ? '' : typeof v === 'string' ? v : JSON.stringify(v))

function countOf(rows: Planned[]) {
  const c = (k: PreviewRowDto['kind']) => rows.filter((r) => r.kind === k).length
  return { created: c('NEW'), updated: c('UPDATE'), unchanged: c('UNCHANGED'), conflict: c('CONFLICT'), error: c('ERROR') }
}

function toBatchDto(ctx: Ctx, b: {
  id: string; filename: string; status: string; uploadedAt: Date; appliedAt: Date | null; revertedAt: Date | null
  rowCount: number; createdCount: number | null; updatedCount: number | null; unchangedCount: number | null
  conflictCount: number | null; errorCount: number | null; fileKey: string | null; version: number
}, now = new Date()): ImportBatchDto {
  return {
    id: b.id, filename: b.filename, status: b.status as ImportBatchDto['status'],
    uploadedAt: kstStamp(b.uploadedAt), appliedAt: b.appliedAt ? kstStamp(b.appliedAt) : null,
    revertedAt: b.revertedAt ? kstStamp(b.revertedAt) : null,
    rowCount: b.rowCount, created: b.createdCount, updated: b.updatedCount, unchanged: b.unchangedCount,
    conflict: b.conflictCount, error: b.errorCount, hasOriginal: b.fileKey !== null, version: b.version,
    // 되돌리기는 시스템 운영자만, 적용 뒤 3개월까지(03-flows 14)
    revertable: canRevertImport(ctx) && b.status === 'APPLIED' && b.appliedAt !== null && b.appliedAt > revertDeadline(now),
  }
}

// ── 올리기·미리보기·적용·버리기 ─────────────────────────

/** 원본을 저장하고 묶음을 READY 로 만든다. 아직 자산은 바뀌지 않는다. */
export async function createImport(ctx: Ctx, input: { filename: string; bytes: Uint8Array }): Promise<{ id: string }> {
  requireImport(ctx)
  if (input.bytes.byteLength > MAX_BYTES) throw new Invalid('1MB 까지 받습니다. 파일을 나눠 올리십시오.')
  const { rows } = readCsv(decode(input.bytes))
  const filename = input.filename.slice(0, 200) || 'import.csv'
  const id = crypto.randomUUID()
  const key = keyOf(id)
  // 파일을 먼저 두고 행을 만든다 — 저장소(S3)는 DB 트랜잭션에 들어오지 않는다. 행을 못 만들면 지운다.
  await fileStore().put(key, input.bytes, 'text/csv')
  try {
    return await prisma.$transaction(async (tx) => {
      const after = await tx.importBatch.create({ data: { id, filename, fileKey: key, uploadedBy: ctx.userId, rowCount: rows.length } })
      await writeChangeLog(tx, ctx, {
        entity: 'import_batch', entityId: id, type: 'IMPORT_UPLOAD',
        label: `${filename} — ${rows.length}행`, action: 'CREATE', after,
      })
      return { id }
    })
  } catch (e) {
    await fileStore().delete(key).catch(() => {})
    throw e
  }
}

async function batchOf(id: string) {
  const b = await prisma.importBatch.findUnique({ where: { id } })
  if (!b) throw new NotFound()
  return b
}

export async function getImportPreview(ctx: Ctx, batchId: string): Promise<ImportPreviewDto> {
  requireImport(ctx)
  const b = await batchOf(batchId)
  // 적용한 묶음은 원본이 정리된 뒤에도 충돌 기록을 보여 준다(03-flows 14 "원본과 묶음의 보관")
  const csv = b.status === 'READY' || b.fileKey ? await loadCsv(b.fileKey) : null
  const planned = b.status === 'READY' && csv ? await planRows(ctx, csv.rows) : []
  const conflicts = b.status === 'APPLIED' || b.status === 'REVERTED'
    ? await prisma.importConflict.findMany({ where: { batchId }, orderBy: { rowNo: 'asc' } })
    : []
  return {
    batch: toBatchDto(ctx, b),
    ignored: (csv?.header.ignored ?? []).map((c) => ({ column: c, reason: ko.ignoredReason(c) })),
    unknown: csv?.header.unknown ?? [],
    counts: countOf(planned),
    rows: planned.map(({ apply: _apply, ...dto }) => dto),
    conflicts: conflicts.map((c) => ({
      rowNo: c.rowNo, matchType: c.matchType, field: c.field, oldValue: c.oldValue, newValue: c.newValue,
    })),
  }
}

/**
 * 적용. 다시 대조해서 신규·변경만 **한 트랜잭션으로** 적용하고 충돌을 남긴다. 한 행이라도 적용 중에
 * 실패하면 전부 되돌아간다(03-flows 14). 행마다 이력이 남는다 — 전이 먼저, 칸 변경 나중.
 */
export async function applyImport(ctx: Ctx, input: { batchId: string; version: number }) {
  requireImport(ctx)
  const b = await batchOf(input.batchId)
  if (b.status !== 'READY') throw new Conflict('이미 처리한 가져오기입니다.')
  const { rows } = await loadCsv(b.fileKey)
  const planned = await planRows(ctx, rows)
  const counts = countOf(planned)

  await prisma.$transaction(async (tx) => {
    const repos = reposIn(tx)
    for (const r of planned) {
      const a = r.apply
      if (!a || (r.kind !== 'NEW' && r.kind !== 'UPDATE')) continue
      if (r.kind === 'NEW') {
        const created = await registerImported(repos, {
          assetNo: a.assetNo,
          classCode: a.fields.classId ? await getClassCode(ctx, a.fields.classId) : null,
          fields: a.fields, actorId: ctx.userId, batchId: b.id,
        })
        if (a.transition) await transitionImported(repos, { ...a.transition, assetId: created.id, actorId: ctx.userId, batchId: b.id })
        continue
      }
      let version = a.version!
      if (a.transition) version = (await transitionImported(repos, { ...a.transition, assetId: a.assetId!, actorId: ctx.userId, batchId: b.id })).version
      if (a.fieldsChanged) await updateImported(repos, { assetId: a.assetId!, version, fields: a.fields, actorId: ctx.userId, batchId: b.id })
    }
    const conflicts = planned.filter((r) => r.kind === 'CONFLICT' && r.conflict)
    if (conflicts.length > 0) {
      await tx.importConflict.createMany({
        data: conflicts.map((r) => ({
          batchId: b.id, rowNo: r.rowNo, matchType: r.conflict!.matchType, field: r.conflict!.field,
          oldValue: r.conflict!.oldValue, newValue: r.conflict!.newValue, action: 'SKIPPED',
        })),
      })
    }
    const done = await tx.importBatch.updateMany({
      where: { id: b.id, status: 'READY', version: input.version },
      data: {
        status: 'APPLIED', appliedBy: ctx.userId, appliedAt: new Date(), version: { increment: 1 },
        createdCount: counts.created, updatedCount: counts.updated, unchangedCount: counts.unchanged,
        conflictCount: counts.conflict, errorCount: counts.error,
      },
    })
    if (done.count === 0) throw new Conflict('그 사이 이 가져오기가 바뀌었습니다. 화면을 새로 고치십시오.')
    const after = await tx.importBatch.findUniqueOrThrow({ where: { id: b.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'import_batch', entityId: b.id, type: 'IMPORT_APPLY',
      label: `${b.filename} — 신규 ${counts.created} · 변경 ${counts.updated} · 충돌 ${counts.conflict} · 오류 ${counts.error}`,
      action: 'UPDATE', before: b, after,
    })
  }, { timeout: 120_000, maxWait: 10_000 })
  return counts
}

export async function discardImport(ctx: Ctx, input: { batchId: string; version: number }): Promise<void> {
  requireImport(ctx)
  await prisma.$transaction(async (tx) => {
    const before = await tx.importBatch.findUnique({ where: { id: input.batchId } })
    if (!before) throw new NotFound()
    const r = await tx.importBatch.updateMany({
      where: { id: before.id, status: 'READY', version: input.version },
      data: { status: 'DISCARDED', version: { increment: 1 } },
    })
    if (r.count === 0) throw new Conflict('그 사이 이 가져오기가 바뀌었습니다. 화면을 새로 고치십시오.')
    await writeChangeLog(tx, ctx, {
      entity: 'import_batch', entityId: before.id, type: 'IMPORT_DISCARD',
      label: before.filename, action: 'UPDATE', before, after: { ...before, status: 'DISCARDED' },
    })
  })
}

/** 가져오기 이력. 되돌리기는 여기서 들어간다(screens "되돌리기"). */
export async function listImports(ctx: Ctx): Promise<ImportBatchDto[]> {
  requireImport(ctx)
  const rows = await prisma.importBatch.findMany({ orderBy: { uploadedAt: 'desc' }, take: 50 })
  return rows.map((b) => toBatchDto(ctx, b))
}

// ── 되돌리기 (시스템 운영자, 3개월) ─────────────────────────

function requireRevert(ctx: Ctx) {
  if (!canRevertImport(ctx)) throw new NotFound()
}

/** 확인 팝업에 보일 것 — 되돌릴 자산과, 뒤에 또 바뀌어 건너뛸 자산. */
export async function getRevertPlan(ctx: Ctx, batchId: string): Promise<RevertPlanDto> {
  requireRevert(ctx)
  const b = await batchOf(batchId)
  if (b.status !== 'APPLIED') throw new Conflict('적용한 가져오기만 되돌립니다.')
  const plan = await prisma.$transaction((tx) => planImportRevert(tx, b.id, new Date()))
  const briefs = await listAssetBriefs(ctx, [...plan.revert, ...plan.skip].map((x) => x.assetId))
  const label = (id: string) => briefs.get(id) ?? { assetNo: '—', name: '—' }
  return {
    revert: plan.revert.map((x) => ({ assetId: x.assetId, assetNo: label(x.assetId).assetNo, name: label(x.assetId).name })),
    skip: plan.skip.map((x) => ({ assetId: x.assetId, assetNo: label(x.assetId).assetNo, name: label(x.assetId).name, reason: x.reason })),
  }
}

export async function revertImport(ctx: Ctx, input: { batchId: string; version: number }) {
  requireRevert(ctx)
  const now = new Date()
  return prisma.$transaction(async (tx) => {
    const before = await tx.importBatch.findUnique({ where: { id: input.batchId } })
    if (!before) throw new NotFound()
    if (before.status !== 'APPLIED' || !before.appliedAt || before.appliedAt <= revertDeadline(now)) {
      throw new Conflict('적용 뒤 3개월 안의 가져오기만 되돌립니다.')
    }
    const r = await tx.importBatch.updateMany({
      where: { id: before.id, status: 'APPLIED', version: input.version },
      data: { status: 'REVERTED', revertedBy: ctx.userId, revertedAt: now, version: { increment: 1 } },
    })
    if (r.count === 0) throw new Conflict('그 사이 이 가져오기가 바뀌었습니다. 화면을 새로 고치십시오.')
    const plan = await revertImported(tx, { batchId: before.id, actorId: ctx.userId, now })
    const after = await tx.importBatch.findUniqueOrThrow({ where: { id: before.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'import_batch', entityId: before.id, type: 'IMPORT_REVERT',
      label: `${before.filename} — 되돌림 ${plan.revert.length} · 건너뜀 ${plan.skip.length}`,
      action: 'UPDATE', before, after,
    })
    return { reverted: plan.revert.length, skipped: plan.skip.length }
  }, { timeout: 120_000, maxWait: 10_000 })
}

// ── 보관 기간 정리 (매일 02:00) ─────────────────────────

function monthsBefore(now: Date, n: number): Date {
  const d = new Date(now)
  d.setUTCMonth(d.getUTCMonth() - n)
  return d
}

/**
 * 원본 1개월 · 묶음·충돌 적용 뒤 3개월(03-flows 14 "원본과 묶음의 보관"). 묶음마다 원본을 먼저 지우고,
 * 한 트랜잭션에서 행을 바꾸고 `IMPORT_PURGE` 를 남긴다. 원본에 사용자 이메일이 있다 — 지운 기록이 남아야 한다.
 */
export async function runImportCleanup(now = new Date()): Promise<{ files: number; batches: number }> {
  const store = fileStore()
  const stale = await prisma.importBatch.findMany({
    where: { uploadedAt: { lt: monthsBefore(now, 1) }, fileKey: { not: null } },
    select: { id: true, fileKey: true, status: true, filename: true },
  })
  for (const b of stale) {
    await store.delete(b.fileKey!)
    await prisma.$transaction(async (tx) => {
      const status = b.status === 'READY' ? 'DISCARDED' : b.status
      const r = await tx.importBatch.updateMany({
        where: { id: b.id, fileKey: b.fileKey },
        data: { fileKey: null, status, ...(status !== b.status ? { version: { increment: 1 } } : {}) },
      })
      if (r.count === 0) return
      await writeSystemChangeLog(tx, {
        entity: 'import_batch', entityId: b.id, type: 'IMPORT_PURGE',
        label: `${b.filename} — 원본 삭제(보관 1개월)`, action: 'UPDATE',
        before: { fileKey: b.fileKey, status: b.status }, after: { fileKey: null, status },
      })
    })
  }

  // 되돌리기 기간과 같은 기준 — 적용한 것은 적용 시각, 적용하지 않은 것은 올린 시각
  const cutoff = revertDeadline(now)
  const expired = await prisma.importBatch.findMany({
    where: { OR: [{ appliedAt: { lt: cutoff } }, { appliedAt: null, uploadedAt: { lt: cutoff } }] },
  })
  for (const b of expired) {
    if (b.fileKey) await store.delete(b.fileKey)
    await prisma.$transaction(async (tx) => {
      await tx.importConflict.deleteMany({ where: { batchId: b.id } })
      const r = await tx.importBatch.deleteMany({ where: { id: b.id } })
      if (r.count === 0) return
      await writeSystemChangeLog(tx, {
        entity: 'import_batch', entityId: b.id, type: 'IMPORT_PURGE',
        label: `${b.filename} — 묶음·충돌 기록 삭제(보관 3개월)`, action: 'DELETE', before: b,
      })
    })
  }
  return { files: stale.length, batches: expired.length }
}
