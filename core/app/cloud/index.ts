// 클라우드 자원 목록 매일 자동 대조(03-decisions 13-280 · 리뷰 R-233, 03-flows 31, 05-operations "외부 연동" · "스케줄 작업").
//
// 설치처 클라우드 계정의 자원 목록을 **읽기 전용 권한**으로 받아 원장의 자산(속성 `resource_id`)과 자원 ID 로 맞춘다.
// 사람이 파일을 내려받거나 올리는 단계는 없다. 자동으로 등록하거나 폐기하지 않는다 — 새로 생긴 자원은 결과 화면의 "일괄 등록",
// 원장에만 남은 자산은 "목록에 없음" 표시(`cloud_missing`) 뒤 기존 폐기 흐름.
//
// 실패는 까닭 코드(`CONFIG` · `AUTH` · `HTTP` · `NETWORK` · `PARSE`)로만 남긴다 — 자격 · 역할 ARN · 응답은 남기지 않는다(절대 규칙 9).

import type { Prisma } from '@prisma/client'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { kstDayStart, kstToday, shiftDayYears } from '@/core/domain/day'
import {
  CLOUD_PROVIDER_LABEL, CloudParseError, cloudProviderOf, matchCloud,
  type CloudFailReason, type CloudItem, type CloudProvider, type LedgerCloud,
} from '@/core/domain/cloud/parse'
import {
  CloudAuthError, CloudConfigError, CloudHttpError, listAwsResources, realCloudFetch, type CloudFetch,
} from './aws'
import { storedCreds } from './credential'

export type { CloudFetch } from './aws'

/** 원장 쪽 대조 열쇠 — 클라우드 분류 템플릿의 속성 키(03-flows 23) */
export const RESOURCE_ID_KEY = 'resource_id'

/** 지금 설치처의 공급자 — 비었으면 연동 안 함 */
export const cloudProvider = (): CloudProvider | null => cloudProviderOf(process.env.CLOUD_PROVIDER)

export function reasonOf(e: unknown): CloudFailReason {
  if (e instanceof CloudConfigError) return 'CONFIG'
  if (e instanceof CloudAuthError) return 'AUTH'
  if (e instanceof CloudHttpError) return e.status === 401 || e.status === 403 ? 'AUTH' : 'HTTP'
  if (e instanceof CloudParseError) return 'PARSE'
  return 'NETWORK'
}

/**
 * 원장의 대조 대상 — 속성 `resource_id` 가 있고 폐기하지 않은 자산. 속성 `provider`(제공자)가 다른 공급자로 적힌 자산은
 * 이 공급자의 목록과 맞추지 않는다(GCP 자산이 AWS 목록에 없다고 "목록에 없음" 이 되지 않게). 제공자를 비운 자산은 맞춘다
 */
export async function ledgerCloudIn(tx: Prisma.TransactionClient, provider: CloudProvider): Promise<LedgerCloud[]> {
  const rows = await tx.asset.findMany({
    where: { opStatus: { not: 'DISPOSED' }, attrs: { path: [RESOURCE_ID_KEY], string_contains: '' } },
    select: { id: true, attrs: true },
  })
  const out: LedgerCloud[] = []
  for (const r of rows) {
    const a = (r.attrs ?? {}) as Record<string, unknown>
    const id = typeof a[RESOURCE_ID_KEY] === 'string' ? a[RESOURCE_ID_KEY].trim() : ''
    const p = typeof a.provider === 'string' ? a.provider.trim() : ''
    if (!id || (p && p !== CLOUD_PROVIDER_LABEL[provider])) continue
    out.push({ assetId: r.id, resourceId: id })
  }
  return out
}

export type CloudSyncResult =
  | { skipped: 'no-provider' }
  | { ok: true; resources: number; added: number; missing: number; same: number; errors: number }
  | { ok: false; reason: CloudFailReason }

/**
 * 매일 작업 `cloud-sync`. 공급자가 없으면 아무것도 하지 않는다. 받은 목록으로 **한 트랜잭션에서** 자원 목록(`cloud_resource`) ·
 * 목록에 없음(`cloud_missing`) · 실행 기록을 함께 바꿔 쓴다(절대 규칙 6). 실패하면 실행 기록만 남기고 운영 경보 한 줄 — 이전 목록 · 표시는 그대로.
 */
export async function syncCloud(
  fetchFn: CloudFetch = realCloudFetch, alert: (text: string) => Promise<void> = defaultAlert, now = new Date(),
): Promise<CloudSyncResult> {
  const provider = cloudProvider()
  if (!provider) return { skipped: 'no-provider' }

  let items: CloudItem[]
  let bad: number
  try {
    ;({ items, bad } = await listAwsResources(fetchFn, process.env, { stored: await storedCreds() }))
  } catch (e) {
    const reason = reasonOf(e)
    await prisma.cloudSyncRun.create({ data: { provider, startedAt: now, ok: false, failReason: reason } })
    log.warn({ provider, reason }, '클라우드 목록 대조 실패')
    try {
      await alert(`[K-ITAM] 클라우드 목록 대조 실패 — ${provider} · ${reason} · ${kstToday(now)}`)
    } catch {
      log.warn({ provider }, '클라우드 목록 대조 실패 경보를 보내지 못했다')
    }
    return { ok: false, reason }
  }

  // 같은 자원 ID 가 여럿이면(다른 리전 · 계정의 같은 이름) 앞의 것 하나 — 대조 열쇠가 자원 ID 하나라 구별하지 않는다
  const byId = new Map<string, CloudItem>()
  for (const i of items) if (!byId.has(i.resourceId)) byId.set(i.resourceId, i)

  const result = await prisma.$transaction(async (tx) => {
    const ledger = await ledgerCloudIn(tx, provider)
    const m = matchCloud([...byId.values()], ledger)

    // 자원 목록을 그날 것으로 바꿔 쓴다 — 처음 본 시각은 남긴다
    const prev = await tx.cloudResource.findMany({ where: { provider }, select: { resourceId: true, firstSeenAt: true } })
    const first = new Map(prev.map((p) => [p.resourceId, p.firstSeenAt]))
    await tx.cloudResource.deleteMany({ where: { provider } })
    if (byId.size > 0) {
      await tx.cloudResource.createMany({
        data: [...byId.values()].map((i) => ({
          provider, resourceId: i.resourceId, arn: i.arn, resourceType: i.resourceType, region: i.region, accountId: i.accountId,
          tags: i.tags, firstSeenAt: first.get(i.resourceId) ?? now, lastSeenAt: now,
        })),
      })
    }

    // 목록에 없음 — 다시 계산해 바꿔 쓴다. 이미 표시된 자산은 처음 표시 시각을 남긴다
    const was = await tx.cloudMissing.findMany({ select: { assetId: true, since: true } })
    const since = new Map(was.map((w) => [w.assetId, w.since]))
    await tx.cloudMissing.deleteMany({})
    if (m.missing.length > 0) {
      await tx.cloudMissing.createMany({ data: m.missing.map((assetId) => ({ assetId, since: since.get(assetId) ?? now })) })
    }

    const run = { resources: byId.size, added: m.added.length, missing: m.missing.length, same: m.same, errors: bad + m.duplicated }
    await tx.cloudSyncRun.create({ data: { provider, startedAt: now, ok: true, ...run } })
    return run
  }, { timeout: 120_000 })
  return { ok: true, ...result }
}

async function defaultAlert(text: string): Promise<void> {
  const { postMessenger } = await import('@/core/app/notify')
  await postMessenger(text)
}

/** 대조 실행 기록의 보관 기간(05-operations "보관 기간 정리 작업") */
const RUN_RETAIN_YEARS = 1

/** `cloud-run-cleanup` — 1년 지난 실행 기록을 지운다. 건수 · 까닭 코드뿐이라 지운 사실은 남기지 않는다 */
export async function purgeCloudRuns(now = new Date()): Promise<{ deleted: number }> {
  const before = kstDayStart(shiftDayYears(kstToday(now), -RUN_RETAIN_YEARS))
  const r = await prisma.cloudSyncRun.deleteMany({ where: { startedAt: { lt: before } } })
  return { deleted: r.count }
}
