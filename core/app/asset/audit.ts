// 실사가 자산에 남기는 것 — 실사 미확인 표시와 이력(03-flows 9).
// inventory-audit(층 2)이 자기 표(audit_item)와 자산을 **한 트랜잭션에서** 바꿔야 하므로
// 트랜잭션을 여기서 열지 않고, 부르는 쪽이 연 트랜잭션의 저장소(reposIn)를 받는다.
import type { AssetEventRepo, AssetRepo } from '@/core/domain/asset/repo'
import { applyIncident, INCIDENT_EVENT } from '@/core/domain/asset/incident'
import { NotFound } from '@/core/domain/errors'

type Repos = { asset: AssetRepo; event: AssetEventRepo }

async function load(repos: Repos, assetId: string) {
  const a = await repos.asset.findById(assetId)
  if (!a) throw new NotFound(assetId)
  return a
}

/** 확인. 실사 미확인 표시가 있으면 내린다. 확인 자체가 이력이다 — 표시가 없어도 남긴다. */
export async function recordAuditCheck(repos: Repos, input: { assetId: string; actorId: string }) {
  const before = await load(repos, input.assetId)
  const after = { ...before, auditUnchecked: false }
  if (before.auditUnchecked) await repos.asset.save(after)
  await repos.event.append({
    assetId: before.id, type: 'AUDIT_CHECK', before, after,
    actorId: input.actorId, source: 'ui',
  })
}

/** 회차 마감 때 확인하지 못한 자산 — 실사 미확인 표시. */
export async function recordAuditMiss(repos: Repos, input: { assetId: string; actorId: string }) {
  const before = await load(repos, input.assetId)
  const after = { ...before, auditUnchecked: true }
  await repos.asset.save(after)
  await repos.event.append({
    assetId: before.id, type: 'AUDIT_MISS', before, after,
    actorId: input.actorId, source: 'ui',
  })
}

/**
 * 회차 마감의 미확인 자산을 일괄로 — 자산마다 `recordAuditMiss` 와 같은 표시 · 이력(이전 · 이후 값, version 증가)을 남기되
 * 조회 · 갱신 · 이력을 묶어 보낸다. 미확인 수천 대도 한 트랜잭션 안에서 끝난다(리뷰 R-380).
 */
export async function recordAuditMissMany(repos: Repos, input: { assetIds: readonly string[]; actorId: string }) {
  if (input.assetIds.length === 0) return
  const befores = await repos.asset.findManyByIds(input.assetIds)
  if (befores.length !== new Set(input.assetIds).size) throw new NotFound('asset')
  await repos.asset.setAuditUncheckedMany(befores, true)
  await repos.event.appendMany(befores.map((before) => ({
    assetId: before.id, type: 'AUDIT_MISS' as const, before, after: { ...before, auditUnchecked: true },
    actorId: input.actorId, source: 'ui' as const,
  })))
}

/**
 * 실사 자동 확인을 일괄로(docs/flows/inventory-audit "자동 확인", 13-469 · 리뷰 R-435) — 자산마다 `recordAuditCheck` 와 같은 표시 해제 ·
 * `AUDIT_CHECK` 한 줄을 남기되 수행자 없음 · `source` `system` 이다. 조회 · 갱신 · 이력을 묶어 보낸다(`recordAuditMissMany` 와 같은 꼴).
 */
export async function recordAuditCheckMany(repos: Repos, input: { assetIds: readonly string[] }) {
  if (input.assetIds.length === 0) return
  const befores = await repos.asset.findManyByIds(input.assetIds)
  if (befores.length !== new Set(input.assetIds).size) throw new NotFound('asset')
  const flagged = befores.filter((b) => b.auditUnchecked)
  await repos.asset.setAuditUncheckedMany(flagged, false)
  await repos.event.appendMany(befores.map((before) => ({
    assetId: before.id, type: 'AUDIT_CHECK' as const, before,
    after: before.auditUnchecked ? { ...before, auditUnchecked: false } : before,
    actorId: null, source: 'system' as const,
  })))
}

/**
 * 유예가 지난 미확인 자산을 조사 대상으로 올린다 — 사고 상태 `INVESTIGATING`.
 * 이미 다른 사고 상태(분실 의심 등)면 그대로 둔다 — 판정할 자리가 이미 있다(03-flows 9).
 *
 * @returns 사고 상태를 올렸으면 true
 */
export async function escalateAuditMiss(repos: Repos, input: { assetId: string }): Promise<boolean> {
  const before = await load(repos, input.assetId)
  if (before.incidentStatus !== 'NONE') return false
  const after = applyIncident(before, 'ESCALATE')
  await repos.asset.save(after)
  await repos.event.append({
    assetId: before.id, type: INCIDENT_EVENT.ESCALATE, before, after,
    actorId: null, source: 'system',
  })
  return true
}
