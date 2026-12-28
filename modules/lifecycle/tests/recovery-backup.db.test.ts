// 핵심 자산 복구 계획의 마지막 백업 줄 · 백업 시각 수집(03-flows 40 "마지막 백업" · 05-operations `cloud-backup` · 리뷰 R-291).
// DB 를 쓰는 테스트다. AWS 로 나갈 수 없으므로 AWS Backup 응답을 고정한다. 계정 번호 · ARN · 키는 지어낸 값이다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { cleanDb } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { CloudHttpError, type CloudFetch } from '@/core/app/cloud/aws'
import { cloudBackupDenied, collectCloudBackups } from '@/core/app/cloud/backup'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { getAsset, registerAsset, updateRecoveryPlan } from '../service'

const admin: Ctx = { ...asCtx('u-admin', OLD_ADMIN), features: new Set<FeatureId>([...DEFAULT_ON, 'recovery-plan']) }
const blank = { classId: null, model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null, serial: null }
const ARN = (id: string) => `arn:aws:ec2:ap-northeast-2:111122223333:instance/${id}`
const RDS = 'arn:aws:rds:us-east-1:111122223333:db:example-db'

/** IMDS 로 임시 자격을 받고, AWS Backup 은 리전마다 정해 둔 줄을 돌려준다 */
function aws(o: { results?: Record<string, { ResourceArn: string; LastBackupTime: number }[]>; status?: number } = {}) {
  const asked: string[] = []
  const f: CloudFetch = vi.fn(async (req) => {
    asked.push(`${req.method} ${req.url}`)
    if (req.url.startsWith('http://169.254.169.254/')) {
      if (req.url.endsWith('/api/token')) return 'imds-token'
      if (req.url.endsWith('/security-credentials/')) return 'role\n'
      return JSON.stringify({ Code: 'Success', AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: 'x', Token: 'y' })
    }
    const m = req.url.match(/^https:\/\/backup\.([a-z0-9-]+)\.amazonaws\.com\/resources\//)
    if (m) {
      if (o.status) throw new CloudHttpError(o.status)
      expect(req.body ?? '').toBe('')
      expect(req.headers.authorization).toMatch(/\/backup\/aws4_request/)
      return JSON.stringify({ Results: o.results?.[m[1]!] ?? [] })
    }
    throw new CloudHttpError(404)
  })
  return { f, asked }
}

const sec = (iso: string) => new Date(iso).getTime() / 1000

beforeEach(async () => {
  await cleanDb()
  vi.spyOn(log, 'warn').mockImplementation((() => {}) as never)
  process.env.CLOUD_PROVIDER = 'aws'
})
afterEach(() => {
  vi.restoreAllMocks()
  delete process.env.CLOUD_PROVIDER
})
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

async function cloudCore(resourceId: string | null, rpo: 'H1' | 'D1' | 'W1' | 'NONE' | null = 'D1') {
  const a = await registerAsset(admin, { name: `결제 서버 ${resourceId ?? '없음'}`, attrs: resourceId ? { resource_id: resourceId } : {}, ...blank })
  await prisma.asset.update({ where: { id: a.id }, data: { ciaA: 3 } })
  await updateRecoveryPlan(admin, { id: a.id, version: null, rto: 'H4', rpo, alternative: null, ownerId: null, attachmentId: null })
  return a
}
async function resource(id: string, arn: string, region: string) {
  const now = new Date()
  await prisma.cloudResource.create({ data: { provider: 'AWS', resourceId: id, arn, resourceType: 'ec2:instance', region, accountId: '111122223333', firstSeenAt: now, lastSeenAt: now } })
}

describe('백업 시각 수집 cloud-backup', () => {
  it('자원 목록의 리전마다 GET /resources/?maxResults=1000 — 서명한 질의, 본문 없음. 줄을 바꿔 쓰고 실행 기록 BACKUP', async () => {
    await resource('i-0aa', ARN('i-0aa'), 'ap-northeast-2')
    await resource('db-1', RDS, 'us-east-1')
    const { f, asked } = aws({
      results: {
        'ap-northeast-2': [{ ResourceArn: ARN('i-0aa'), LastBackupTime: sec('2026-12-23T00:00:00Z') }, { ResourceArn: 'x', LastBackupTime: 1 }],
        'us-east-1': [{ ResourceArn: RDS, LastBackupTime: 1766448000.087 }],
      },
    })
    const now = new Date('2026-12-23T06:20:00Z')
    expect(await collectCloudBackups(f, now)).toEqual({ ok: true, regions: 2, resources: 2, errors: 1 })
    expect(asked.filter((u) => u.includes('backup.'))).toEqual([
      'GET https://backup.ap-northeast-2.amazonaws.com/resources/?maxResults=1000',
      'GET https://backup.us-east-1.amazonaws.com/resources/?maxResults=1000',
    ])
    const rows = await prisma.cloudBackup.findMany({ orderBy: { resourceArn: 'asc' } })
    expect(rows.map((r) => [r.resourceArn, r.lastBackupAt.toISOString()])).toEqual([
      [ARN('i-0aa'), '2026-12-23T00:00:00.000Z'],
      [RDS, new Date(1766448000087).toISOString()],
    ])
    expect(await prisma.cloudSyncRun.findFirst({ where: { kind: 'BACKUP' } })).toMatchObject({ ok: true, resources: 2, errors: 1 })
  })

  it('권한 없음(403)이면 이전 값을 그대로 두고 AUTH 로 남긴다 — 외부 연동 줄 "백업 조회 · 권한 없음" 의 근거', async () => {
    await resource('i-0aa', ARN('i-0aa'), 'ap-northeast-2')
    await prisma.cloudBackup.create({ data: { provider: 'AWS', resourceArn: ARN('i-0aa'), lastBackupAt: new Date('2026-12-01T00:00:00Z'), fetchedAt: new Date() } })
    expect(await collectCloudBackups(aws({ status: 403 }).f)).toEqual({ ok: false, reason: 'AUTH' })
    expect(await prisma.cloudBackup.count()).toBe(1)
    expect(await cloudBackupDenied()).toBe(true)
  })

  it('공급자가 없거나 자원 목록이 비었으면 아무것도 하지 않는다', async () => {
    delete process.env.CLOUD_PROVIDER
    expect(await collectCloudBackups(aws().f)).toEqual({ skipped: 'no-provider' })
    process.env.CLOUD_PROVIDER = 'aws'
    expect(await collectCloudBackups(aws().f)).toEqual({ skipped: 'no-resources' })
    expect(await prisma.cloudSyncRun.count()).toBe(0)
  })
})

describe('복구 계획 구획 "마지막 백업" 줄', () => {
  it('자원 ID 가 맞은 자산만 — 값 · 받은 시각, 허용(1일)을 넘으면 over, 기록이 없으면 at null', async () => {
    const old = await cloudCore('i-old')
    const fresh = await cloudCore('i-new', 'W1')
    const none = await cloudCore('i-none')
    const plain = await cloudCore(null)
    for (const id of ['i-old', 'i-new', 'i-none']) await resource(id, ARN(id), 'ap-northeast-2')
    const t = Date.now() / 1000
    await collectCloudBackups(aws({
      results: { 'ap-northeast-2': [{ ResourceArn: ARN('i-old'), LastBackupTime: t - 2 * 86400 }, { ResourceArn: ARN('i-new'), LastBackupTime: t - 2 * 86400 }] },
    }).f)
    const b = async (id: string) => (await getAsset(admin, id))!.recovery!.backup
    expect(await b(old.id)).toMatchObject({ over: true })
    expect((await b(old.id))!.at).not.toBeNull()
    expect(await b(fresh.id)).toMatchObject({ over: false }) // 허용 1주
    expect(await b(none.id)).toMatchObject({ at: null, over: false })
    expect(await b(plain.id)).toBeNull()
  })

  it('수집 기록이 없거나 권한 없음 · 공급자 없음 · 그날 자원 목록에 없음이면 줄 없음', async () => {
    const a = await cloudCore('i-0aa')
    const b = async () => (await getAsset(admin, a.id))!.recovery!.backup
    expect(await b()).toBeNull() // 자원 목록에 없음
    await resource('i-0aa', ARN('i-0aa'), 'ap-northeast-2')
    expect(await b()).toBeNull() // 수집 기록 없음
    await collectCloudBackups(aws({ results: { 'ap-northeast-2': [{ ResourceArn: ARN('i-0aa'), LastBackupTime: Date.now() / 1000 }] } }).f)
    expect(await b()).toMatchObject({ over: false })
    await collectCloudBackups(aws({ status: 403 }).f, new Date(Date.now() + 1000))
    expect(await b()).toBeNull() // 권한 없음
    delete process.env.CLOUD_PROVIDER
    expect(await b()).toBeNull()
  })
})
