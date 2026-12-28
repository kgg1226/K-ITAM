// 클라우드 네트워크 구성도 수집(03-flows 43 · 05-operations `cloud-map` · 03-decisions 13-350 · 리뷰 R-294).
// 그날 자원 목록(`cloud_resource`)에 있는 리전마다 VPC · 서브넷 · 라우팅 표 · 게이트웨이 · 피어링 · 서버 · 보안 그룹 · 로드 밸런서 · DB 설정을
// 읽어 `cloud_map` 한 줄을 바꿔 쓴다 — 실행 기록 `cloud_sync_run` kind MAP 과 같은 트랜잭션(절대 규칙 6).
// 실패는 까닭 코드만 남기고 이전 그림은 그대로 둔다 — 자격 · 응답 본문은 남기지 않는다(절대 규칙 9).

import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import type { CloudFailReason } from '@/core/domain/cloud/parse'
import { asCloudMapData, asUnplaced, buildCloudMap, type CloudMapData, type MapRegionRead, type Unplaced } from '@/core/domain/cloud/map'
import { featuresNow } from '@/core/app/settings/features'
import { listAwsMapInputs, realCloudFetch, resolveCreds, type CloudFetch } from './aws'
import { storedCreds } from './credential'
import { cloudProvider, ledgerCloudIn, reasonOf } from './index'

export type CloudMapCollect =
  | { skipped: 'feature-off' | 'no-provider' | 'no-resources' }
  | { ok: true; regions: number; drawn: number; unplaced: number; errors: number }
  | { ok: false; reason: CloudFailReason }

/** 하루 한 번(06:50, 외부 공개 판정 뒤). 리전 하나라도 실패하면 아무것도 바꾸지 않는다 — 반쪽 그림을 만들지 않는다 */
export async function collectCloudMap(fetchFn: CloudFetch = realCloudFetch, now = new Date()): Promise<CloudMapCollect> {
  if (!(await featuresNow()).has('cloud-map')) return { skipped: 'feature-off' }
  const provider = cloudProvider()
  if (!provider) return { skipped: 'no-provider' }
  const resources = await prisma.cloudResource.findMany({ where: { provider }, select: { region: true, resourceId: true, resourceType: true } })
  const regions = [...new Set(resources.map((r) => r.region))].sort()
  if (regions.length === 0) return { skipped: 'no-resources' }

  const reads: MapRegionRead[] = []
  let errors = 0
  try {
    const creds = await resolveCreds(fetchFn, await storedCreds())
    for (const region of regions) {
      const { bad, ...read } = await listAwsMapInputs(fetchFn, creds, region)
      reads.push(read)
      errors += bad
    }
  } catch (e) {
    const reason = reasonOf(e)
    await prisma.cloudSyncRun.create({ data: { provider, kind: 'MAP', startedAt: now, ok: false, failReason: reason } })
    log.warn({ provider, reason }, '클라우드 구성도 수집 실패')
    return { ok: false, reason }
  }

  const { map, unplaced } = buildCloudMap(reads, resources)
  const drawn = map.servers.length + map.lbs.length + map.dbs.length
  await prisma.$transaction(async (tx) => {
    const data = { collectedAt: now, map: map as object, unplaced: unplaced as object[] }
    await tx.cloudMap.upsert({ where: { provider }, create: { provider, ...data }, update: data })
    await tx.cloudSyncRun.create({ data: { provider, kind: 'MAP', startedAt: now, ok: true, resources: drawn, missing: unplaced.length, errors } })
  })
  return { ok: true, regions: regions.length, drawn, unplaced: unplaced.length, errors }
}

export type CloudMapView = {
  provider: string
  /** 마지막 성공 수집 — 없으면 null("아직 수집하지 않았습니다") */
  collectedAt: Date | null
  map: CloudMapData | null
  unplaced: Unplaced[]
  /** 마지막 실행이 실패면 그 까닭(그림은 이전 것) */
  failed: { at: Date; reason: string } | null
  /** 자원 ID → 자산 ID(원장 속성 `resource_id`) */
  ledger: Map<string, string>
  /** 외부 공개 판정(42)이 외부 공개로 본 자원 ID — 기능 `public-servers` 가 꺼져 있으면 부르는 쪽이 비운다 */
  exposed: Set<string>
}

/** 구성도 클라우드 탭이 읽는 값. 공급자가 없으면 null(탭 숨김). 인가는 부르는 쪽(asset-map service)이 본다 */
export async function readCloudMap(): Promise<CloudMapView | null> {
  const provider = cloudProvider()
  if (!provider) return null
  return prisma.$transaction(async (tx) => {
    const row = await tx.cloudMap.findUnique({ where: { provider } })
    const last = await tx.cloudSyncRun.findFirst({ where: { provider, kind: 'MAP' }, orderBy: { startedAt: 'desc' }, select: { ok: true, failReason: true, startedAt: true } })
    const ledger = new Map<string, string>()
    for (const l of await ledgerCloudIn(tx, provider)) ledger.set(l.resourceId, l.assetId)
    const exposed = new Set((await tx.cloudExposure.findMany({ where: { provider, exposed: true }, select: { resourceId: true } })).map((r) => r.resourceId))
    return {
      provider,
      collectedAt: row?.collectedAt ?? null,
      map: row ? asCloudMapData(row.map) : null,
      unplaced: row ? asUnplaced(row.unplaced) : [],
      failed: last && !last.ok ? { at: last.startedAt, reason: last.failReason ?? 'NETWORK' } : null,
      ledger,
      exposed,
    }
  })
}
