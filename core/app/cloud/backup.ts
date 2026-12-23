// 클라우드 자원의 마지막 백업 시각 수집(03-flows 40 "마지막 백업" · 05-operations `cloud-backup` · 리뷰 R-291).
// 그날 자원 목록(`cloud_resource`)에 있는 리전마다 AWS Backup 보호 자원 목록을 읽어 `cloud_backup` 을 바꿔 쓴다.
// 실행 기록은 `cloud_sync_run` kind BACKUP. 실패는 까닭 코드만 남기고 이전 값은 그대로 둔다 — 자격 · 응답 본문은 남기지 않는다(절대 규칙 9).
// 표시 줄 하나라 경보는 보내지 않는다(권한 없음은 외부 연동 줄의 "백업 조회 · 권한 없음").

import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import type { CloudFailReason } from '@/core/domain/cloud/parse'
import type { CloudBackupItem } from '@/core/domain/cloud/backup'
import { listAwsProtectedResources, realCloudFetch, resolveCreds, type CloudFetch } from './aws'
import { storedCreds } from './credential'
import { cloudProvider, RESOURCE_ID_KEY, reasonOf } from './index'

export type CloudBackupCollect =
  | { skipped: 'no-provider' | 'no-resources' }
  | { ok: true; regions: number; resources: number; errors: number }
  | { ok: false; reason: CloudFailReason }

/** 하루 한 번(06:20, 자원 대조 뒤). 리전 하나라도 실패하면 아무것도 바꾸지 않고 실패로 남긴다 — 절반만 바뀐 표를 만들지 않는다 */
export async function collectCloudBackups(fetchFn: CloudFetch = realCloudFetch, now = new Date()): Promise<CloudBackupCollect> {
  const provider = cloudProvider()
  if (!provider) return { skipped: 'no-provider' }
  const regions = (await prisma.cloudResource.findMany({ where: { provider }, distinct: ['region'], select: { region: true }, orderBy: { region: 'asc' } }))
    .map((r) => r.region)
  if (regions.length === 0) return { skipped: 'no-resources' }

  const items: CloudBackupItem[] = []
  let errors = 0
  try {
    const creds = await resolveCreds(fetchFn, await storedCreds())
    for (const region of regions) {
      const page = await listAwsProtectedResources(fetchFn, creds, region)
      items.push(...page.items)
      errors += page.bad
    }
  } catch (e) {
    const reason = reasonOf(e)
    await prisma.cloudSyncRun.create({ data: { provider, kind: 'BACKUP', startedAt: now, ok: false, failReason: reason } })
    log.warn({ provider, reason }, '클라우드 백업 시각 수집 실패')
    return { ok: false, reason }
  }

  // 같은 ARN 이 둘이면 늦은 시각 하나
  const latest = new Map<string, Date>()
  for (const i of items) {
    const was = latest.get(i.arn)
    if (!was || was < i.lastBackupAt) latest.set(i.arn, i.lastBackupAt)
  }
  await prisma.$transaction(async (tx) => {
    await tx.cloudBackup.deleteMany({ where: { provider } })
    if (latest.size > 0) {
      await tx.cloudBackup.createMany({ data: [...latest].map(([resourceArn, lastBackupAt]) => ({ provider, resourceArn, lastBackupAt, fetchedAt: now })) })
    }
    await tx.cloudSyncRun.create({ data: { provider, kind: 'BACKUP', startedAt: now, ok: true, resources: latest.size, errors } })
  }, { timeout: 60_000 })
  return { ok: true, regions: regions.length, resources: latest.size, errors }
}

// ── 읽기 창구(lifecycle 모듈 · 화면) ─────────────────────────────

/** 마지막 수집이 권한 없음(`AUTH`)인가 — 그러면 복구 계획 구획에 줄을 그리지 않고 외부 연동 줄에 "백업 조회 · 권한 없음" */
export async function cloudBackupDenied(): Promise<boolean> {
  const p = cloudProvider()
  if (!p) return false
  const last = await prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'BACKUP' }, orderBy: { startedAt: 'desc' }, select: { ok: true, failReason: true } })
  return !!last && !last.ok && last.failReason === 'AUTH'
}

/**
 * 한 자산의 마지막 백업 — 줄을 그리지 않으면 null(연동 없음 · 자원 ID 없음 · 그날 자원 목록에 없음 · 권한 없음 · 수집 기록 없음).
 * 그리면 `at`(백업 기록이 없으면 null)과 `fetchedAt`(받은 시각, 출처 title)
 */
export type CloudBackupOf = { at: string | null; fetchedAt: string } | null
export async function cloudBackupOfAsset(attrs: unknown): Promise<CloudBackupOf> {
  const p = cloudProvider()
  if (!p) return null
  const a = (attrs ?? {}) as Record<string, unknown>
  const id = typeof a[RESOURCE_ID_KEY] === 'string' ? a[RESOURCE_ID_KEY].trim() : ''
  if (!id) return null
  const [res, lastOk, denied] = await Promise.all([
    prisma.cloudResource.findUnique({ where: { provider_resourceId: { provider: p, resourceId: id } }, select: { arn: true } }),
    prisma.cloudSyncRun.findFirst({ where: { provider: p, kind: 'BACKUP', ok: true }, orderBy: { startedAt: 'desc' }, select: { startedAt: true } }),
    cloudBackupDenied(),
  ])
  if (!res || !lastOk || denied) return null
  const b = await prisma.cloudBackup.findUnique({ where: { provider_resourceArn: { provider: p, resourceArn: res.arn } }, select: { lastBackupAt: true, fetchedAt: true } })
  return { at: b?.lastBackupAt.toISOString() ?? null, fetchedAt: (b?.fetchedAt ?? lastOk.startedAt).toISOString() }
}
