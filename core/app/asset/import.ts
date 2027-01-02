// CSV 가져오기가 자산에 하는 일 — 등록·전이·칸 변경·되돌리기(03-flows 14).
// integrity(층 2)가 자기 표(import_batch·import_conflict)와 자산을 **한 트랜잭션에서** 바꾸므로
// 트랜잭션을 여기서 열지 않고 부르는 쪽의 저장소(reposIn)·트랜잭션을 받는다(절대 규칙 6).
// 이력은 모두 source = csv 와 batchId 를 단다.
import type { Prisma } from '@prisma/client'
import type { AssetEventRepo, AssetNoIssuer, AssetRepo } from '@/core/domain/asset/repo'
import type { Asset, Cia } from '@/core/domain/asset/types'
import {
  STOCK_CIA, acceptReturn, assign, completeWipe, repairIn, repairOut,
} from '@/core/domain/asset/rules'
import { Conflict, Invalid, NotFound } from '@/core/domain/errors'
import { isExampleAssetNo } from '@/core/domain/asset-no-format'
import { reposIn } from '@/core/infra/prisma/asset-repo'
import { nextOsDetail } from '@/core/domain/asset/os-detail'
import { kstToday } from '@/core/domain/day'

type Repos = { asset: AssetRepo; event: AssetEventRepo; assetNo: AssetNoIssuer }

/** IMPORT_UPDATE 가 바꾸고 되돌리기가 되돌리는 칸 — 상태·사용자·사고·실사·CIA 는 들지 않는다. */
export type Descriptive = Pick<Asset,
  'name' | 'serial' | 'classId' | 'attrs' | 'model' | 'osProduct' | 'osRelease' | 'osEdition' | 'osDetail' | 'warrantyUntil' | 'eolUntil'>

const DESCRIPTIVE_KEYS: (keyof Descriptive)[] = [
  'name', 'serial', 'classId', 'attrs', 'model', 'osProduct', 'osRelease', 'osEdition', 'osDetail', 'warrantyUntil', 'eolUntil',
]

/** 되돌리기가 복원하는 칸 — 가져오는 칸과 OS 상세 버전의 기록일(13-444 · R-414 "가져오기 취소는 두 값을 모두 복원") */
const REVERT_KEYS: (keyof Asset)[] = [...DESCRIPTIVE_KEYS, 'osDetailAt']

/** 신규 행. 자산번호가 적혀 있으면 그 번호, 비면 양식대로 발급(2026-11-07). 재고로 등록한다. */
export async function registerImported(
  repos: Repos,
  input: { assetNo: string | null; classCode: string | null; fields: Descriptive; actorId: string; batchId: string },
): Promise<Asset> {
  // 예시 행은 미리보기에서 건너뛴다(03-flows 14 "예시 파일"). 여기까지 오면 계획이 잘못된 것이다.
  if (isExampleAssetNo(input.assetNo)) throw new Invalid(`예시 행(${input.assetNo})은 등록하지 않습니다.`)
  if (input.assetNo && (await repos.asset.findByAssetNo(input.assetNo))) {
    throw new Conflict(`자산번호 ${input.assetNo} 는 이미 있습니다.`)
  }
  if (input.fields.serial && (await repos.asset.findBySerial(input.fields.serial))) {
    throw new Conflict(`시리얼 ${input.fields.serial} 은 이미 등록되어 있습니다.`)
  }
  const created = await repos.asset.create({
    ...input.fields,
    // 기록일은 받지 않는다 — 값이 있으면 오늘(13-444 · R-414)
    ...nextOsDetail({ osDetail: null, osDetailAt: null }, input.fields.osDetail, kstToday()),
    assetNo: input.assetNo ?? (await repos.assetNo.issue(input.classCode)),
    opStatus: 'IN_STOCK', incidentStatus: 'NONE', auditUnchecked: false,
    holderId: null, cia: STOCK_CIA, ciaSource: 'INHERITED', inheritedFrom: null,
  })
  await repos.event.append({
    assetId: created.id, type: 'REGISTER', before: null, after: created,
    actorId: input.actorId, source: 'csv', batchId: input.batchId,
  })
  return created
}

export type ImportTransition = {
  /** 폐기는 없다 — 가져오기로 폐기하지 않는다(03-decisions 13-10, R-35 리뷰 51). 폐기는 자산 상세의 확인 · 사유를 거친다 */
  action: 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT'
  holderId?: string
  grade?: { cia: Cia; jobRoleId: string } | null
  repairTo?: 'IN_USE' | 'WIPE_REQUIRED'
}

/** 상태 전이 — 화면의 동작과 같은 규칙과 같은 이벤트 이름. 칸 변경보다 **먼저** 남긴다(03-flows 14). */
export async function transitionImported(
  repos: Repos,
  input: ImportTransition & { assetId: string; actorId: string; batchId: string },
): Promise<Asset> {
  const before = await repos.asset.findById(input.assetId)
  if (!before) throw new NotFound(input.assetId)
  let after: Asset
  switch (input.action) {
    case 'ASSIGN': after = assign(before, input.holderId!, input.grade ?? null); break
    case 'RETURN': after = acceptReturn(before); break
    case 'WIPE_DONE': after = completeWipe(before); break
    case 'REPAIR_IN': after = repairIn(before); break
    case 'REPAIR_OUT': after = repairOut(before, input.repairTo ?? 'IN_USE'); break
  }
  await repos.asset.save(after)
  const saved = { ...after, version: after.version + 1 }
  await repos.event.append({
    assetId: before.id, type: input.action, before, after: saved,
    actorId: input.actorId, source: 'csv', batchId: input.batchId,
  })
  return saved
}

/** 칸 변경. 미리보기 때 본 version 으로 저장한다 — 그 사이 바뀐 자산이면 묶음 전체가 되돌아간다. */
export async function updateImported(
  repos: Repos,
  input: { assetId: string; version: number; fields: Descriptive; actorId: string; batchId: string },
): Promise<void> {
  const before = await repos.asset.findById(input.assetId)
  if (!before) throw new NotFound(input.assetId)
  if (input.fields.serial && input.fields.serial !== before.serial) {
    const dup = await repos.asset.findBySerial(input.fields.serial)
    if (dup && dup.id !== before.id) throw new Conflict(`시리얼 ${input.fields.serial} 은 이미 ${dup.assetNo} 에 등록되어 있습니다.`)
  }
  const after = { ...before, ...input.fields, ...nextOsDetail(before, input.fields.osDetail, kstToday()), version: input.version }
  await repos.asset.save(after)
  await repos.event.append({
    assetId: before.id, type: 'IMPORT_UPDATE', before, after: { ...after, version: input.version + 1 },
    actorId: input.actorId, source: 'csv', batchId: input.batchId,
  })
}

// ── 되돌리기 ─────────────────────────────────────────────

/** 되돌릴 수 있는 기간 — 3개월(03-flows 14). */
export function revertDeadline(now: Date): Date {
  const d = new Date(now)
  d.setUTCMonth(d.getUTCMonth() - 3)
  return d
}

export type RevertPlan = {
  revert: { assetId: string; eventId: string }[]
  skip: { assetId: string; reason: 'CHANGED_LATER' | 'EXPIRED' }[]
}

/**
 * 묶음의 IMPORT_UPDATE 마다 되돌릴지 정한다. **그 자산의 마지막 이벤트가 이 IMPORT_UPDATE 일 때만**
 * 되돌린다 — 뒤에 또 바뀌었으면 건너뛴다(2026-11-07). 같은 트랜잭션의 이벤트는 시각이 같을 수
 * 있으므로, 시각이 같으면 다른 묶음의 이벤트인지까지 본다.
 */
export async function planImportRevert(
  db: Prisma.TransactionClient,
  batchId: string,
  now: Date,
): Promise<RevertPlan> {
  const updates = await db.assetEvent.findMany({
    where: { batchId, type: 'IMPORT_UPDATE' },
    select: { id: true, assetId: true, occurredAt: true },
  })
  const deadline = revertDeadline(now)
  const out: RevertPlan = { revert: [], skip: [] }
  for (const u of updates) {
    if (u.occurredAt < deadline) { out.skip.push({ assetId: u.assetId, reason: 'EXPIRED' }); continue }
    const later = await db.assetEvent.count({
      where: {
        assetId: u.assetId,
        id: { not: u.id },
        OR: [
          { occurredAt: { gt: u.occurredAt } },
          { occurredAt: u.occurredAt, NOT: { batchId } },
        ],
      },
    })
    if (later > 0) out.skip.push({ assetId: u.assetId, reason: 'CHANGED_LATER' })
    else out.revert.push({ assetId: u.assetId, eventId: u.id })
  }
  return out
}

/** 묶음을 되돌릴 때 실제로 되돌린 자산 수 — 그 묶음의 `REVERT` 이벤트 수(13-239 ③ "변경 n건을 되돌렸습니다"). */
export async function countImportReverts(db: Prisma.TransactionClient, batchId: string): Promise<number> {
  return db.assetEvent.count({ where: { batchId, type: 'REVERT' } })
}

/** 칸만 되돌린다. 등록과 상태 전이는 되돌리지 않는다 — 그 길이 원장에 없다. */
export async function revertImported(
  tx: Prisma.TransactionClient,
  input: { batchId: string; actorId: string; now: Date },
): Promise<RevertPlan> {
  const plan = await planImportRevert(tx, input.batchId, input.now)
  const repos = reposIn(tx)
  for (const r of plan.revert) {
    const ev = await tx.assetEvent.findUniqueOrThrow({ where: { id: r.eventId }, select: { before: true } })
    const was = (ev.before ?? {}) as Record<string, unknown>
    const before = await repos.asset.findById(r.assetId)
    if (!before) throw new NotFound(r.assetId)
    const restored = Object.fromEntries(REVERT_KEYS.map((k) => [k, was[k] ?? (k === 'attrs' ? {} : null)])) as Partial<Asset>
    const after = { ...before, ...restored }
    await repos.asset.save(after)
    await repos.event.append({
      assetId: before.id, type: 'REVERT', before, after: { ...after, version: after.version + 1 },
      actorId: input.actorId, source: 'ui', batchId: input.batchId,
    })
  }
  return plan
}
