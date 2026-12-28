// 클라우드 자원의 외부 공개 판정(03-flows 42 · 05-operations `cloud-exposure` · 03-decisions 13-319 · 리뷰 R-271).
// 그날 자원 목록(`cloud_resource`)에 있는 리전마다 EC2 · 보안그룹 · 로드 밸런서 · RDS 설정을 읽어 `cloud_exposure` 를 바꿔 쓰고,
// 판정이 생기거나 풀린 자산에 `asset_event` `PUBLIC_EXPOSURE`(수행자 "자동 확인") — 같은 트랜잭션(절대 규칙 6).
// 실행 기록은 `cloud_sync_run` kind EXPOSURE. 실패는 까닭 코드만 남기고 이전 판정은 그대로 둔다 — 자격 · 응답 본문은 남기지 않는다(절대 규칙 9).

import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { reposIn } from '@/core/infra/prisma/asset-repo'
import type { CloudFailReason } from '@/core/domain/cloud/parse'
import { judgeExposure, type DbInstance, type Ec2Instance, type LoadBalancer } from '@/core/domain/cloud/exposure'
import { featuresNow } from '@/core/app/settings/features'
import { publicMarksIn, PUBLIC_EXPOSURE_EVENT, type PublicMark } from '@/core/app/asset/public'
import { listAwsExposureInputs, realCloudFetch, resolveCreds, type CloudFetch } from './aws'
import { storedCreds } from './credential'
import { cloudProvider, reasonOf } from './index'

export type CloudExposureCollect =
  | { skipped: 'feature-off' | 'no-provider' | 'no-resources' }
  | { ok: true; regions: number; resources: number; exposed: number; changed: number; errors: number }
  | { ok: false; reason: CloudFailReason }

const brief = (m: PublicMark | undefined) => (m?.exposed ? { exposed: true, address: m.address, ports: m.ports } : { exposed: false, address: null, ports: [] })

/** 하루 한 번(06:40, 자원 대조 · 백업 수집 뒤). 리전 하나라도 실패하면 아무것도 바꾸지 않는다 — 절반만 바뀐 표를 만들지 않는다 */
export async function collectCloudExposure(fetchFn: CloudFetch = realCloudFetch, now = new Date()): Promise<CloudExposureCollect> {
  if (!(await featuresNow()).has('public-servers')) return { skipped: 'feature-off' }
  const provider = cloudProvider()
  if (!provider) return { skipped: 'no-provider' }
  const regions = (await prisma.cloudResource.findMany({ where: { provider }, distinct: ['region'], select: { region: true }, orderBy: { region: 'asc' } }))
    .map((r) => r.region)
  if (regions.length === 0) return { skipped: 'no-resources' }

  const instances: Ec2Instance[] = []
  const loadBalancers: LoadBalancer[] = []
  const databases: DbInstance[] = []
  const groups = new Map<string, string[]>()
  let errors = 0
  try {
    const creds = await resolveCreds(fetchFn, await storedCreds())
    for (const region of regions) {
      const got = await listAwsExposureInputs(fetchFn, creds, region)
      instances.push(...got.instances)
      loadBalancers.push(...got.loadBalancers)
      databases.push(...got.databases)
      for (const [id, ports] of got.groups) groups.set(id, ports)
      errors += got.bad
    }
  } catch (e) {
    const reason = reasonOf(e)
    await prisma.cloudSyncRun.create({ data: { provider, kind: 'EXPOSURE', startedAt: now, ok: false, failReason: reason } })
    log.warn({ provider, reason }, '클라우드 외부 공개 판정 실패')
    return { ok: false, reason }
  }

  const rows = judgeExposure({ instances, loadBalancers, databases, groups })
  const changed = await prisma.$transaction(async (tx) => {
    // 클라우드 판정만 비교한다 — 클라우드 밖 확인 줄은 이 작업이 바꾸지 않는다
    const before = new Map([...(await publicMarksIn(tx))].filter(([, m]) => m.source === 'CLOUD'))
    await tx.cloudExposure.deleteMany({ where: { provider } })
    if (rows.length > 0) {
      await tx.cloudExposure.createMany({ data: rows.map((r) => ({ provider, ...r, checkedAt: now })) })
    }
    const after = new Map([...(await publicMarksIn(tx))].filter(([, m]) => m.source === 'CLOUD'))
    let n = 0
    for (const id of new Set([...before.keys(), ...after.keys()])) {
      const was = !!before.get(id)?.exposed
      const is = !!after.get(id)?.exposed
      if (was === is) continue
      n++
      await reposIn(tx).event.append({
        assetId: id, type: PUBLIC_EXPOSURE_EVENT, before: brief(before.get(id)), after: brief(after.get(id)), actorId: null, source: 'system', note: null,
      })
    }
    await tx.cloudSyncRun.create({ data: { provider, kind: 'EXPOSURE', startedAt: now, ok: true, resources: rows.length, added: rows.filter((r) => r.exposed).length, errors } })
    return n
  }, { timeout: 60_000 })
  return { ok: true, regions: regions.length, resources: rows.length, exposed: rows.filter((r) => r.exposed).length, changed, errors }
}

/** 마지막 판정이 권한 없음(`AUTH`)인가 — 외부 연동 줄 "공개 판정 · 권한 없음" */
export async function cloudExposureDenied(): Promise<boolean> {
  const p = cloudProvider()
  if (!p) return false
  const last = await prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'EXPOSURE' }, orderBy: { startedAt: 'desc' }, select: { ok: true, failReason: true } })
  return !!last && !last.ok && last.failReason === 'AUTH'
}
