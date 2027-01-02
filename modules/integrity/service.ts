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
import { canImportAssets, canRevertImport } from '@/core/domain/auth/policy'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { decodeCsvBytes, type CsvEncoding } from '@/core/domain/csv/decode'
import { judgeLost, lostText, onlyLostDiffers } from '@/core/domain/csv/lost'
import { isSheetError, sheetErrorText } from '@/core/domain/csv/sheet-error'
import { CsvError, parseCsv } from '@/core/domain/csv/parse'
import { kstStamp, kstToday, readImportDay } from '@/core/domain/day'
import { maskName } from '@/core/domain/mask'
import { toCsv } from '@/core/domain/csv/write'
import { writeChangeLog, writeSystemChangeLog } from '@/core/app/record/change-log'
import { actorNameLabeler } from '@/core/app/account/names'
import {
  countImportReverts, planImportRevert, registerImported, revertDeadline, revertImported, transitionImported, updateImported,
  type ImportTransition,
} from '@/core/app/asset/import'
import { hasAnyAsset, listAssetBriefs, listAssetsByKeys, type ImportAssetDto } from '@/modules/lifecycle/reads'
import {
  findLeafClassByCodeOrPath, getClassCode, listLeafClassPaths, listRemovableClassIds, listResolvedAttrDefs, validateAttrs, type AttrDefDto, type ClassPathDto,
} from '@/modules/classification/reads'
import { findPersonByEmail, getAssignTarget, listPersonNames } from '@/modules/directory/reads'
import type {
  ImportBatchDto, ImportPreviewDto, ImportTemplateClassDto, ImportTemplateDto, PreviewRowDto, RevertPlanDto,
} from './dto'
import {
  COLUMNS, DISPOSE_NOT_IMPORTED, MEDIA_NOT_IMPORTED, ROUNDTRIP, TEXT_FIELDS, applyValues, isExcelExponent, isSameHolderName, keepReason, keptNote, lostLeadingZeros, attrFormatLabel, buildTemplate, changeLines, columnOf, dayError, isExampleRow, isMediaAssignRow, matchRow, planTransition, readAttrValue, readHeader,
  readOpStatus, readRow, templateFilename, type Descriptive, type Header, type RowValues,
  ignoredGroupsOf,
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

/** UTF-8 · CP949 해석은 가져오기 다섯 종류가 같은 함수다(리뷰 R-415) */
function decode(bytes: Uint8Array): { text: string; encoding: CsvEncoding } {
  try {
    return decodeCsvBytes(bytes)
  } catch (e) {
    if (e instanceof CsvError) throw new Invalid(e.message)
    throw e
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
  if (table.length < 2) throw new Invalid('머리글과 데이터가 한 행 이상 있어야 합니다.')
  if (table.length - 1 > MAX_ROWS) throw new Invalid('2,000행까지 받습니다. 파일을 나눠 업로드하십시오.')
  const header = readHeader(table[0]!, table.slice(1))
  if ('error' in header) throw new Invalid(header.error)
  return { header, rows: table.slice(1).map((cells) => readRow(header, cells)) }
}

async function loadCsv(fileKey: string | null) {
  const bytes = fileKey ? await fileStore().get(fileKey) : null
  if (!bytes) throw new Conflict('원본이 보관 기간(1개월)이 지나 삭제되었습니다. 다시 업로드하십시오.')
  const d = decode(bytes)
  // 형식은 CP949 에 없는 글자의 판정에 쓴다(13-454 · 리뷰 R-422) — 미리보기와 적용이 같은 원본에서 같은 값을 얻는다
  return { ...readCsv(d.text), encoding: d.encoding }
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
  osProduct: null, osRelease: null, osEdition: null, osDetail: null, warrantyUntil: null, eolUntil: null,
}

function current(a: ImportAssetDto): Descriptive {
  return {
    name: a.name, serial: a.serial, classId: a.classId, attrs: a.attrs, model: a.model,
    osProduct: a.osProduct, osRelease: a.osRelease, osEdition: a.osEdition, osDetail: a.osDetail,
    warrantyUntil: a.warrantyUntil, eolUntil: a.eolUntil,
  }
}

/**
 * 행마다 판정한다. **예시 행(자산번호가 `예시-` 로 시작)은 판정하지 않고 센다**(03-flows 14 "예시 파일") — 받은 예시 파일을
 * 그대로 올려도 오류가 나지 않는다. 행 번호는 원본 그대로다.
 */
async function planRows(ctx: Ctx, all: RowValues[], encoding: CsvEncoding): Promise<{ planned: Planned[]; examples: number }> {
  const rows = all.map((row, i) => ({ row, rowNo: i + 2 })).filter((x) => !isExampleRow(x.row.values)) // 머리글이 1행
  const examples = all.length - rows.length
  const nos = rows.map((r) => r.row.values.assetNo).filter((x): x is string => Boolean(x))
  // 엑셀 지수 표기 시리얼은 대조 키로 쓰지 않는다(03-flows 14 "내보낸 파일을 다시 가져올 때", 13-402 ③) — 앞 여섯 자리가 같은 두 장비가 같은 값이 된다
  const keySerial = (x: string | undefined) => (x && !isExcelExponent(x) ? x : undefined)
  const serials = rows.map((r) => keySerial(r.row.values.serial)).filter((x): x is string => Boolean(x))
  const assets = await listAssetsByKeys(ctx, nos, serials)
  const byNo = new Map(assets.map((a) => [a.assetNo, a]))
  const bySerial = new Map(assets.filter((a) => a.serial).map((a) => [a.serial!, a]))
  // 지금 사용자의 이름 — 사용자 칸의 이름이 지금 사용자와 같은지만 본다(13-402 ②). 화면으로 보내지 않고 이름으로 사람을 찾지 않는다
  const holderNames = await listPersonNames(ctx, assets.map((a) => a.holderId).filter((x): x is string => Boolean(x)))
  let leaves: ClassPathDto[] | undefined

  const classes = new Map<string, { id: string; code: string } | 'dup' | null>()
  /** 분류 id → 코드. 미리보기 줄이 분류를 id 가 아니라 CSV 의 분류 코드로 적는다(리뷰 R-82 가) */
  const codeOfClass = new Map<string, string>()
  const defsOf = new Map<string, AttrDefDto[]>()
  const people = new Map<string, { id: string; status: string } | null>()
  const seenNo = new Map<string, number>()
  const seenSerial = new Map<string, number>()
  // 보조저장매체 표시 분류(물려받은 것까지, 13-255) — 미리보기와 적용 때 **각각** 다시 읽는다. 적용은 이 함수를 다시 부르므로
  // 그 사이 분류 표시가 켜졌으면 적용 때 오류로 바뀐다(03-decisions 13-260, 리뷰 R-198)
  const removable = new Set(await listRemovableClassIds(ctx))
  const out: Planned[] = []

  for (const { row, rowNo } of rows) {
    // 유지한 칸은 이 행의 값에서 뺀다 — 미리보기와 적용이 같은 계획을 쓰므로 원본 행은 건드리지 않는다
    const v = { ...row.values }
    const errors: string[] = []
    /** 기존 값을 유지한 칸의 회색 한 줄(03-flows 14 "내보낸 파일을 다시 가져올 때") */
    const notes: string[] = []
    const base: Planned = { rowNo, kind: 'ERROR', assetNo: v.assetNo ?? null, label: v.name ?? v.assetNo ?? v.serial ?? '—', changes: [], action: null, conflict: null, errors, notes }

    // 수식 오류 값(`#N/A` · `#REF!`)은 같은 칸의 다른 오류보다 먼저 판정하고, 있으면 그 행의 나머지 판정을 하지 않는다(13-455 · 리뷰 R-423).
    // 대조 키가 오류 값이면 대조 결과(충돌 · 신규)도 의미가 없다
    const sheet = [
      ...Object.entries(row.values).map(([f, x]) => [columnOf(f), x] as const),
      ...Object.entries(row.attrs).map(([k, x]) => [columnOf(`attrs.${k}`), x] as const),
    ].flatMap(([col, x]) => (isSheetError(x) ? [sheetErrorText(col, x)] : []))
    if (sheet.length > 0) { errors.push(...sheet); out.push(base); continue }

    // 같은 파일 안의 겹침 — 두 행이 같은 자산을 고치면 뒤 행이 앞 행을 덮는다
    if (v.assetNo) {
      if (seenNo.has(v.assetNo)) errors.push(`${seenNo.get(v.assetNo)}행과 자산번호가 같습니다.`)
      else seenNo.set(v.assetNo, rowNo)
    }
    if (keySerial(v.serial)) {
      if (seenSerial.has(v.serial!)) errors.push(`${seenSerial.get(v.serial!)}행과 시리얼이 같습니다.`)
      else seenSerial.set(v.serial!, rowNo)
    }
    for (const field of ['warrantyUntil', 'eolUntil'] as const) {
      const e = dayError(columnOf(field), v[field])
      if (e) errors.push(e)
      // `2027/7/2` · `2027-07-02 00:00` 도 받아 `YYYY-MM-DD` 로 비교 · 저장한다(13-402 ⑤)
      else if (v[field] !== undefined) v[field] = readImportDay(v[field]!)!
    }
    const opStatus = v.opStatus ? readOpStatus(v.opStatus) : undefined
    if (v.opStatus && !opStatus) errors.push(ROUNDTRIP.opStatus(v.opStatus))

    let classId: string | null | undefined
    if (v.classCode) {
      // 분류 코드 또는 최상위부터의 경로(내보낸 자산 목록의 분류 열, 13-402 ②)
      if (!classes.has(v.classCode)) {
        leaves ??= await listLeafClassPaths(ctx)
        classes.set(v.classCode, await findLeafClassByCodeOrPath(ctx, v.classCode, leaves))
      }
      const c = classes.get(v.classCode)
      if (c === 'dup') errors.push(ROUNDTRIP.classDup(v.classCode))
      else if (!c) errors.push(judgeLost(encoding, null, v.classCode) === 'error' ? lostText.error('분류', v.classCode) : ROUNDTRIP.classMissing(v.classCode))
      else { classId = c.id; codeOfClass.set(c.id, c.code) }
    }
    let holderId: string | undefined
    // `@` 가 없는 사용자 칸은 이름이다 — 지금 사용자와 같은지만 아래에서 본다(13-402 ②)
    const holderName = v.holderEmail && !v.holderEmail.includes('@') ? v.holderEmail : undefined
    if (v.holderEmail && !holderName) {
      if (!people.has(v.holderEmail)) people.set(v.holderEmail, await findPersonByEmail(ctx, v.holderEmail))
      const p = people.get(v.holderEmail)
      if (!p) errors.push(ROUNDTRIP.holderMissing(v.holderEmail))
      else if (p.status === 'LEFT') errors.push(ROUNDTRIP.holderLeft(v.holderEmail))
      else holderId = p.id
    }

    // 대조 키 — 지수 표기 시리얼과 자산번호로 찾은 자산의 시리얼에서 앞자리 0만 빠진 값은 대조에 쓰지 않는다(03-flows 14, 13-402 ③)
    const byNoHit = v.assetNo ? byNo.get(v.assetNo) ?? null : null
    const serialKey = keySerial(v.serial) && !(byNoHit && lostLeadingZeros(byNoHit.serial, v.serial!)) ? v.serial : undefined
    const found = matchRow(
      { assetNo: v.assetNo, serial: serialKey },
      byNoHit,
      serialKey ? bySerial.get(serialKey) ?? null : null,
    )
    if (found.kind === 'CONFLICT') {
      out.push({ ...base, kind: 'CONFLICT', conflict: found, errors: [] })
      continue
    }
    const existing = found.kind === 'MATCH' ? assets.find((a) => a.id === found.assetId)! : null
    if (holderName) {
      const now = existing?.holderId ? holderNames.get(existing.holderId) : undefined
      if (existing?.holderId && (isSameHolderName(holderName, now, maskName(now)) || (encoding === 'cp949' && onlyLostDiffers(now, holderName)))) holderId = existing.holderId
      else errors.push(ROUNDTRIP.holderName(holderName))
    }
    // 스프레드시트가 바꾼 텍스트 칸(13-402 ③) — 기존 자산은 기존 값을 유지하고 알리며, 신규 자산의 지수 표기는 오류다
    for (const f of TEXT_FIELDS) {
      const got = v[f]
      if (got === undefined) continue
      if (existing) {
        const why = keepReason(existing[f], got)
        if (why) { delete v[f]; notes.push(keptNote(why, columnOf(f))); continue }
      } else if (isExcelExponent(got)) errors.push(ROUNDTRIP.exponent(columnOf(f), got))
      // CP949 파일에 저장되지 않은 글자(13-454 · 리뷰 R-422) — 위치만 다르면 기존 값을 유지하고, 대조할 수 없는 `?` 는 오류
      const lost = judgeLost(encoding, existing?.[f], got)
      if (lost === 'keep') { delete v[f]; notes.push(lostText.kept(columnOf(f))) }
      else if (lost === 'error') errors.push(lostText.error(columnOf(f), got))
    }
    // 찾지 못한 자산번호의 `?` 는 "새 자산" 이 아니라 같은 오류다
    if (!existing && v.assetNo && judgeLost(encoding, null, v.assetNo) === 'error') errors.push(lostText.error(columnOf('assetNo'), v.assetNo))
    if (!existing && !v.name) errors.push('새 자산은 이름이 있어야 합니다.')
    // 폐기는 가져오기로 하지 않는다(03-decisions 13-10, 05-questions R35-1 (가)) — 최고 관리자여도 같다.
    // 이미 폐기한 자산의 "폐기" 는 바꾸는 것이 아니므로 이 오류가 아니다(리뷰 51 둘째 판)
    if (opStatus === 'DISPOSED' && existing?.opStatus !== 'DISPOSED') errors.push(DISPOSE_NOT_IMPORTED)
    const disposed = existing?.opStatus === 'DISPOSED'

    const cur = existing ? current(existing) : EMPTY
    // 속성 값은 글자로 들어온다 — 그 분류의 정의대로 숫자 · 예/아니요를 바꾼 뒤 비교 · 검사한다(03-flows 14 "가져오는 칸")
    const target = classId !== undefined ? classId : cur.classId
    let attrs: Record<string, unknown> = row.attrs
    if (target && Object.keys(row.attrs).length > 0) {
      if (!defsOf.has(target)) defsOf.set(target, await listResolvedAttrDefs(ctx, target))
      const types = new Map(defsOf.get(target)!.map((d) => [d.key, d.type]))
      // `text` 속성도 시리얼과 같다(13-402 ③) — `202612310001` → `2.02612E+11`, `007` → `7`
      const kept = new Set<string>()
      for (const [k, raw] of Object.entries(row.attrs)) {
        if (types.get(k) !== 'text') continue
        const col = columnOf(`attrs.${k}`)
        if (existing) {
          const was = existing.attrs[k]
          const why = keepReason(typeof was === 'string' ? was : null, raw)
          if (why) { kept.add(k); notes.push(keptNote(why, col)); continue }
        } else if (isExcelExponent(raw)) errors.push(ROUNDTRIP.exponent(col, raw))
        const was = existing?.attrs[k]
        const lost = judgeLost(encoding, typeof was === 'string' ? was : null, raw)
        if (lost === 'keep') { kept.add(k); notes.push(lostText.kept(col)) }
        else if (lost === 'error') errors.push(lostText.error(col, raw))
      }
      attrs = Object.fromEntries(Object.entries(row.attrs).filter(([k]) => !kept.has(k)).map(([k, raw]) => [k, types.has(k) ? readAttrValue(types.get(k)!, raw) : raw]))
    }
    const { next, changed } = applyValues(cur, v, attrs, classId)
    // 보조저장매체 배정은 가져오기로 하지 않는다(13-260) — 지금과 같은 사용자는 바뀜이 없으므로 오류가 아니다
    if (isMediaAssignRow({ holderId, classId: target ?? null }, existing ? { holderId: existing.holderId ?? null } : null, removable)) {
      errors.push(MEDIA_NOT_IMPORTED)
    }
    // 이미 폐기한 자산(03-decisions 13-49 · 03-flows 14) — 바뀌는 칸이 있으면 고칠 수 없다. 바뀌는 칸이 없고 상태가 비었거나
    // "폐기" 면 아래 전이 계획이 "바뀜 없음" 이라 그대로(UNCHANGED)가 된다 — 내보낸 파일을 다시 넣어도 폐기 줄이 오류가 되지 않게.
    // 다른 상태(또는 사용자)는 전이 계획이 "상태를 바꿀 수 없습니다" 로 막는다. 쓰지 않을 행이므로 속성 값은 다시 검사하지 않는다
    if (disposed && changed.length > 0) errors.push('폐기된 자산은 수정할 수 없습니다.')
    if (errors.length === 0 && !disposed && next.classId && (classId !== undefined || Object.keys(row.attrs).length > 0)) {
      errors.push(...(await validateAttrs(ctx, next.classId, next.attrs)))
    }

    const plan = errors.length > 0 ? null : planTransition(
      {
        opStatus: existing?.opStatus ?? 'IN_STOCK', holderId: existing?.holderId ?? null,
        sharedOrgId: existing?.sharedOrgId ?? null, repairAfterReturn: existing?.repairAfterReturn ?? false,
        incidentStatus: existing?.incidentStatus ?? 'NONE', incidentKind: existing?.incidentKind ?? null,
      },
      { opStatus: opStatus ?? undefined, holderId },
    )
    let transition: ImportTransition | null = null
    if (plan?.kind === 'ERROR') errors.push(plan.message)
    if (plan?.kind === 'ACTION') {
      if (plan.action === 'ASSIGN' && existing && existing.incidentStatus !== 'NONE') errors.push('사고 상태가 있는 자산은 할당하지 않습니다.')
      transition = { action: plan.action, holderId: plan.holderId, repairTo: plan.repairTo }
      if (plan.action === 'ASSIGN' && plan.holderId && errors.length === 0) {
        transition.grade = (await getAssignTarget(ctx, plan.holderId)).grade
      }
    }
    if (errors.length > 0) { out.push(base); continue }

    const kind = !existing ? 'NEW' : changed.length > 0 || transition ? 'UPDATE' : 'UNCHANGED'
    if (existing && changed.includes('classId') && cur.classId && !codeOfClass.has(cur.classId)) {
      const code = await getClassCode(ctx, cur.classId)
      if (code) codeOfClass.set(cur.classId, code)
    }
    out.push({
      ...base,
      kind,
      assetNo: existing?.assetNo ?? v.assetNo ?? null,
      label: next.name || base.label,
      changes: existing ? changeLines(cur, next, changed, (id) => codeOfClass.get(id)) : [],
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
  return { planned: out, examples }
}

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
  if (input.bytes.byteLength > MAX_BYTES) throw new Invalid('1MB 까지 받습니다. 파일을 나눠 업로드하십시오.')
  const { rows } = readCsv(decode(input.bytes).text)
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
  const { planned, examples } = b.status === 'READY' && csv ? await planRows(ctx, csv.rows, csv.encoding) : { planned: [], examples: 0 }
  const done = b.status === 'APPLIED' || b.status === 'REVERTED'
  const conflicts = done
    ? await prisma.importConflict.findMany({ where: { batchId }, orderBy: { rowNo: 'asc' } })
    : []
  // 결과 줄(13-239) — 적용한 사람은 이름만 적는다(이메일은 정보 공개 범위가 거른다)
  const result = done
    ? {
        appliedBy: (await actorNameLabeler([b.appliedBy]))(b.appliedBy),
        reverted: b.status === 'REVERTED' ? await countImportReverts(prisma, batchId) : null,
      }
    : null
  return {
    batch: toBatchDto(ctx, b),
    ignored: ignoredGroupsOf(csv?.header.ignored ?? []),
    unknown: csv?.header.unknown ?? [],
    counts: countOf(planned),
    examples,
    rows: planned.map(({ apply: _apply, ...dto }) => dto),
    result,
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
  const { rows, encoding } = await loadCsv(b.fileKey)
  const { planned } = await planRows(ctx, rows, encoding)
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
    if (done.count === 0) throw new Conflict('그 사이 이 가져오기가 변경되었습니다. 화면을 새로고침하십시오.')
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
    if (r.count === 0) throw new Conflict('그 사이 이 가져오기가 변경되었습니다. 화면을 새로고침하십시오.')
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
  if (b.status !== 'APPLIED') throw new Conflict('적용한 가져오기만 취소할 수 있습니다.')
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
      throw new Conflict('적용 뒤 3개월 안의 가져오기만 취소할 수 있습니다.')
    }
    const r = await tx.importBatch.updateMany({
      where: { id: before.id, status: 'APPLIED', version: input.version },
      data: { status: 'REVERTED', revertedBy: ctx.userId, revertedAt: now, version: { increment: 1 } },
    })
    if (r.count === 0) throw new Conflict('그 사이 이 가져오기가 변경되었습니다. 화면을 새로고침하십시오.')
    const plan = await revertImported(tx, { batchId: before.id, actorId: ctx.userId, now })
    const after = await tx.importBatch.findUniqueOrThrow({ where: { id: before.id } })
    await writeChangeLog(tx, ctx, {
      entity: 'import_batch', entityId: before.id, type: 'IMPORT_REVERT',
      label: `${before.filename} — 복원 ${plan.revert.length} · 건너뜀 ${plan.skip.length}`,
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


// ── 예시 파일 (03-flows 14 "예시 파일", 05-questions U9-1 · U9-2 (가), 단계 U-9) ──────────────

/** 한 번에 고를 수 있는 분류 수. 주소(`?class=`)에 담기므로 끝없이 늘지 않게 한다. */
export const MAX_TEMPLATE_CLASSES = 20

const choiceOf = (c: ClassPathDto): ImportTemplateClassDto => ({ id: c.id, code: c.codes.at(-1)!, path: c.names.join(' › ') })

/**
 * 고른 분류로 예시 파일을 계산한다. **파일을 저장하지 않는다** — 속성 정의가 바뀌면 다음에 받는 파일이 바뀐다.
 * `strict` 면 말단이 아닌 분류 · 없는 분류 · 빈 선택을 거절한다(내려받기). 화면은 모르는 id 를 버리고 그린다 — 지운 분류가
 * 주소에 남아 있어도 화면이 깨지지 않게.
 */
async function templateOf(ctx: Ctx, classIds: string[], strict: boolean): Promise<ImportTemplateDto> {
  requireImport(ctx)
  const paths = await listLeafClassPaths(ctx)
  const byId = new Map(paths.map((c) => [c.id, c]))
  const ids = [...new Set(classIds)]
  if (strict && ids.length === 0) throw new Invalid('가져올 분류를 하나 이상 선택하십시오.')
  if (ids.length > MAX_TEMPLATE_CLASSES) throw new Invalid(`분류는 ${MAX_TEMPLATE_CLASSES}개까지 선택할 수 있습니다.`)
  const unknown = ids.filter((id) => !byId.has(id))
  if (strict && unknown.length > 0) throw new Invalid('최하위 분류만 선택할 수 있습니다. 목록에서 다시 선택하십시오.')
  const picked = ids.filter((id) => byId.has(id)).map((id) => byId.get(id)!)

  const base = { choices: paths.map(choiceOf), selected: picked.map(choiceOf), common: Object.keys(COLUMNS) }
  if (picked.length === 0) return { ...base, attrs: [], header: [], example: [], filename: null }

  const today = kstToday()
  const withDefs: { path: ClassPathDto; defs: AttrDefDto[] }[] = []
  for (const path of picked) withDefs.push({ path, defs: await listResolvedAttrDefs(ctx, path.id) })
  const t = buildTemplate(withDefs.map((x) => ({ code: x.path.codes.at(-1)!, attrs: x.defs })), today)

  // 정한 곳 — 그 열쇠가 처음 나온 분류에서, 정의가 붙은 단계의 이름
  const sourceOf = (key: string): string => {
    for (const { path, defs } of withDefs) {
      const d = defs.find((x) => x.key === key)
      if (!d) continue
      const name = path.names[path.ids.indexOf(d.classId)] ?? ''
      return d.classId === path.id ? name : ko.templateInherited(name)
    }
    return ''
  }
  return {
    ...base,
    attrs: t.attrs.map((a) => ({
      column: `속성:${a.key}`, label: a.label, format: attrFormatLabel(a), required: a.required, source: sourceOf(a.key),
    })),
    header: t.header,
    example: t.example,
    filename: templateFilename(picked.map((p) => p.codes.at(-1)!), today),
  }
}

/** 가져오기 화면의 예시 파일 칸. 모르는 분류 id 는 버린다. */
export async function getImportTemplatePlan(ctx: Ctx, classIds: string[]): Promise<ImportTemplateDto> {
  return templateOf(ctx, classIds, false)
}

/**
 * 예시 CSV 내려받기(07-permissions "내려받기 지점" — `/api/import/template`, `canImportAssets`). 객체가 없다 — 고른 분류의
 * 속성 정의만 담고 자산 값은 없다. 파일 형식은 월간 내보내기와 같다(UTF-8 BOM · 쉼표 · CRLF · 수식 방지, `toCsv`).
 */
export async function getImportTemplate(ctx: Ctx, classIds: string[]): Promise<{ filename: string; body: string }> {
  if (!canImportAssets(ctx)) throw new NotFound()
  const t = await templateOf(ctx, classIds, true)
  return { filename: t.filename!, body: toCsv(t.header, [t.example]) }
}

/** 대시보드 시작 순서 "자산" 단계의 완료 여부(flows/core-common 49, 리뷰 R-342) — 자산이 **있는지만** 읽는다 */
export async function findStartStepState(): Promise<{ done: boolean }> {
  return { done: await hasAnyAsset() }
}
