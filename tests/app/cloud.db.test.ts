// 클라우드 자원 목록 매일 대조 · 일괄 등록(03-decisions 13-280 · 리뷰 R-233). DB 를 쓰는 테스트다.
// 이 컨테이너에서는 AWS 로 나갈 수 없으므로 응답을 고정한다. 응답 칸 이름은 공개 문서(ListResources · AssumeRole · IMDSv2) 기준,
// 계정 번호 · 자원 ID · 자격은 지어낸 값이다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { CloudHttpError, setSigningClock, signed, type CloudFetch } from '@/core/app/cloud/aws'
import { purgeCloudRuns, syncCloud } from '@/core/app/cloud'
import { canSeeCloudCheck, cloudIntegration, cloudMissingOf, cloudResult, countCloudTodo } from '@/core/app/cloud/read'
import { Forbidden, Invalid } from '@/core/domain/errors'
import { createAttrDef, createClass } from '@/modules/classification/service'
import { listAssetPage, listCloudClasses, registerCloudAssets } from '@/modules/lifecycle/service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const SECRET = 'test-secret-not-real-9c2b'
const SESSION = 'test-session-token-not-real'
const ROLE = 'arn:aws:iam::444455556666:role/kitam-read'
const NOW = new Date('2026-12-20T06:00:00+09:00')
const admin = asCtx('u-admin', OLD_ADMIN)

const arn = (id: string) => (id.startsWith('i-') ? `arn:aws:ec2:ap-northeast-2:111122223333:instance/${id}` : `arn:aws:s3:::${id}`)
const res = (id: string, tags: Record<string, string> = {}) => ({
  Arn: arn(id), ResourceType: id.startsWith('i-') ? 'ec2:instance' : 's3:bucket', Region: id.startsWith('i-') ? 'ap-northeast-2' : 'global',
  OwningAccountId: '111122223333', Properties: [{ Name: 'tags', Data: Object.entries(tags).map(([Key, Value]) => ({ Key, Value })) }],
})

/** 메타데이터 · STS · Resource Explorer 를 흉내 낸다. ids 를 두 쪽으로 나눠 돌려준다 */
function aws(ids: { id: string; tags?: Record<string, string> }[], opts: { listStatus?: number; noImds?: boolean } = {}) {
  const asked: { url: string; method: string; headers: Record<string, string>; body?: string }[] = []
  const f: CloudFetch = vi.fn(async (req) => {
    asked.push(req)
    if (req.url.startsWith('http://169.254.169.254/')) {
      if (opts.noImds) throw new CloudHttpError(404)
      if (req.url.endsWith('/api/token')) return 'imds-token'
      if (req.url.endsWith('/security-credentials/')) return 'kitam-instance-role\n'
      return JSON.stringify({ Code: 'Success', AccessKeyId: 'ASIAEXAMPLE', SecretAccessKey: SECRET, Token: SESSION })
    }
    if (req.url === 'https://sts.amazonaws.com/') {
      return `<AssumeRoleResponse><AssumeRoleResult><Credentials><AccessKeyId>ASIAROLE</AccessKeyId><SecretAccessKey>${SECRET}</SecretAccessKey><SessionToken>${SESSION}</SessionToken></Credentials></AssumeRoleResult></AssumeRoleResponse>`
    }
    if (opts.listStatus) throw new CloudHttpError(opts.listStatus)
    const body = JSON.parse(req.body ?? '{}') as { NextToken?: string }
    const half = Math.ceil(ids.length / 2)
    const page = body.NextToken ? ids.slice(half) : ids.slice(0, half)
    return JSON.stringify({ Resources: page.map((x) => res(x.id, x.tags)), ...(body.NextToken || ids.length <= half ? {} : { NextToken: 'p2' }) })
  })
  return { f, asked }
}

const said: string[] = []
beforeEach(async () => {
  await cleanDb()
  said.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  process.env.CLOUD_AWS_REGION = 'ap-northeast-2'
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of ['CLOUD_PROVIDER', 'CLOUD_AWS_REGION', 'CLOUD_AWS_ROLE_ARN', 'CLOUD_AWS_VIEW_ARN']) delete process.env[k]
})

const asset = (no: string, attrs: Record<string, unknown>, data: Record<string, unknown> = {}) =>
  prisma.asset.create({ data: { assetNo: no, name: no, attrs: attrs as never, ...data } })

describe('signed — Signature Version 4', () => {
  it('botocore 1.45 과 같은 서명(같은 시각 · 자격 · 본문)', () => {
    setSigningClock(() => new Date('2026-12-20T06:00:00Z'))
    const r = signed({ accessKeyId: 'AKIDEXAMPLE', secretAccessKey: 'wJalrXUtnFEMI/K7MDENG+bPxRfiCYEXAMPLEKEY', sessionToken: 'TOKENX' }, {
      method: 'POST', host: 'resource-explorer-2.ap-northeast-2.amazonaws.com', path: '/ListResources', region: 'ap-northeast-2',
      service: 'resource-explorer-2', contentType: 'application/json', body: '{"MaxResults":100}',
    })
    setSigningClock(() => new Date())
    expect(r.headers.authorization).toBe('AWS4-HMAC-SHA256 Credential=AKIDEXAMPLE/20261220/ap-northeast-2/resource-explorer-2/aws4_request, '
      + 'SignedHeaders=content-type;host;x-amz-date;x-amz-security-token, Signature=ad00f95f9e612e72ee0b860c74dec2bfce4a586e33988780c788d0b1205e1030')
    expect(r.url).toBe('https://resource-explorer-2.ap-northeast-2.amazonaws.com/ListResources')
  })
})

describe('syncCloud', () => {
  it('공급자가 없으면 아무것도 하지 않고 화면 값도 없다', async () => {
    const { f } = aws([])
    expect(await syncCloud(f, vi.fn(), NOW)).toEqual({ skipped: 'no-provider' })
    expect(f).not.toHaveBeenCalled()
    expect([await cloudResult(), await countCloudTodo(), canSeeCloudCheck(admin)]).toEqual([null, 0, false])
    expect(await cloudIntegration(NOW)).toEqual({ state: 'NONE' })
  })

  it('자원 ID 로 맞춰 새로 생김 · 목록에 없음 · 그대로 · 오류를 나누고, 쪽을 넘겨 다 읽는다', async () => {
    process.env.CLOUD_PROVIDER = 'aws'
    const same = await asset('CL-1', { resource_id: 'i-0a1b2c3d4e5f', provider: 'AWS' })
    const gone = await asset('CL-2', { resource_id: 'logs-archive-2025' })
    await asset('CL-3', { resource_id: 'orders-db', provider: 'GCP' }) // 다른 공급자 — 맞추지 않는다
    await asset('CL-4', { resource_id: 'old-bucket' }, { opStatus: 'DISPOSED' }) // 폐기 — 맞추지 않는다
    await asset('CL-5', { resource_id: 'dup-bucket' })
    await asset('CL-6', { resource_id: 'dup-bucket' })
    const { f, asked } = aws([
      { id: 'i-0a1b2c3d4e5f' }, { id: 'i-09f8e7d6c5b4', tags: { env: '개발' } }, { id: 'analytics-raw', tags: { Name: '분석 원본', env: '운영' } }, { id: 'dup-bucket' },
    ])
    expect(await syncCloud(f, vi.fn(), NOW)).toEqual({ ok: true, resources: 4, added: 2, missing: 1, same: 1, errors: 2 })
    const lists = asked.filter((a) => a.url.includes('resource-explorer-2'))
    expect(lists.length).toBe(2)
    expect(lists[0]!.url).toBe('https://resource-explorer-2.ap-northeast-2.amazonaws.com/ListResources')
    expect(lists[0]!.headers.authorization).toMatch(/^AWS4-HMAC-SHA256 Credential=ASIAEXAMPLE\//)
    expect(lists[0]!.headers['x-amz-security-token']).toBe(SESSION)
    expect(asked.some((a) => a.url.startsWith('https://sts.'))).toBe(false) // 역할 ARN 이 없으면 맡지 않는다

    expect([await cloudMissingOf(gone.id), await cloudMissingOf(same.id)]).toEqual([true, false])
    const r = await cloudResult()
    expect(r!.last).toMatchObject({ added: 2, missing: 1, same: 1, errors: 2 })
    expect(r!.added.map((x) => [x.resourceId, x.type, x.tags])).toEqual([['analytics-raw', '저장소', '분석 원본 · 운영'], ['i-09f8e7d6c5b4', '서버', '개발']])
    expect(await countCloudTodo()).toBe(3)
    const page = await listAssetPage(admin, { cloudMissing: true })
    expect(page.rows.map((x) => [x.assetNo, x.cloudMissing])).toEqual([['CL-2', true]])

    // 다음 날 원장에서 빠졌던 자원이 다시 보이면 태그가 사라지고, 처음 표시 시각은 남는다
    const next = new Date('2026-12-21T06:00:00+09:00')
    const again = aws([{ id: 'i-0a1b2c3d4e5f' }, { id: 'logs-archive-2025' }])
    expect(await syncCloud(again.f, vi.fn(), next)).toMatchObject({ ok: true, added: 0, missing: 0, same: 2 })
    expect(await cloudMissingOf(gone.id)).toBe(false)
    expect(await prisma.cloudResource.count()).toBe(2)
    expect((await prisma.cloudResource.findFirstOrThrow({ where: { resourceId: 'i-0a1b2c3d4e5f' } })).firstSeenAt).toEqual(NOW)
  })

  it('다른 계정의 역할을 맡고 그 임시 자격으로 서명한다', async () => {
    process.env.CLOUD_PROVIDER = 'aws'
    process.env.CLOUD_AWS_ROLE_ARN = ROLE
    const { f, asked } = aws([{ id: 'i-1a2b' }])
    expect(await syncCloud(f, vi.fn(), NOW)).toMatchObject({ ok: true, resources: 1 })
    const sts = asked.find((a) => a.url === 'https://sts.amazonaws.com/')!
    expect(sts.body).toContain('Action=AssumeRole')
    expect(sts.headers.authorization).toMatch(/Credential=ASIAEXAMPLE\/\d{8}\/us-east-1\/sts\//)
    expect(asked.find((a) => a.url.includes('resource-explorer-2'))!.headers.authorization).toMatch(/Credential=ASIAROLE\//)
  })

  it('실패하면 까닭 코드 · 경보 한 줄만 남기고, 자격 · 역할 ARN · 세션 토큰은 로그 · 경보 · 기록 어디에도 없다', async () => {
    process.env.CLOUD_PROVIDER = 'aws'
    process.env.CLOUD_AWS_ROLE_ARN = ROLE
    const a = await asset('CL-1', { resource_id: 'i-0a1b2c3d4e5f' })
    await syncCloud(aws([]).f, vi.fn(), new Date('2026-12-15T06:00:00+09:00')) // 이전 성공 — 목록에 없음 하나
    const alert = vi.fn(async () => {})
    for (const [day, status] of [['2026-12-16', 403], ['2026-12-17', 500]] as const) {
      expect(await syncCloud(aws([], { listStatus: status }).f, alert, new Date(`${day}T06:00:00+09:00`))).toEqual({ ok: false, reason: status === 403 ? 'AUTH' : 'HTTP' })
    }
    expect(await syncCloud(aws([], { noImds: true }).f, alert, NOW)).toEqual({ ok: false, reason: 'CONFIG' })
    // 이전 목록 · 표시는 그대로
    expect(await cloudMissingOf(a.id)).toBe(true)
    const runs = await prisma.cloudSyncRun.findMany({ orderBy: { startedAt: 'asc' } })
    expect(runs.map((r) => [r.ok, r.failReason])).toEqual([[true, null], [false, 'AUTH'], [false, 'HTTP'], [false, 'CONFIG']])
    expect(await cloudIntegration(NOW)).toMatchObject({ state: 'FAILING', days: 4, warn: true })
    const all = [...said, ...alert.mock.calls.map((c) => JSON.stringify(c)), JSON.stringify(runs)].join('\n')
    for (const s of [SECRET, SESSION, ROLE, '444455556666']) expect(all).not.toContain(s)
    expect(alert).toHaveBeenCalledWith('[K-ITAM] 클라우드 목록 대조 실패 — AWS · AUTH · 2026-12-16')
  })

  it('설정 값 꼴이 틀리면 요청하지 않고 CONFIG', async () => {
    process.env.CLOUD_PROVIDER = 'aws'
    process.env.CLOUD_AWS_REGION = 'evil.example.com/x'
    const { f } = aws([])
    expect(await syncCloud(f, vi.fn(), NOW)).toEqual({ ok: false, reason: 'CONFIG' })
    expect(f).not.toHaveBeenCalled()
  })

  it('실행 기록은 1년 지나면 지운다', async () => {
    process.env.CLOUD_PROVIDER = 'aws'
    await prisma.cloudSyncRun.create({ data: { provider: 'AWS', ok: true, startedAt: new Date('2025-12-01T00:00:00Z') } })
    await prisma.cloudSyncRun.create({ data: { provider: 'AWS', ok: true, startedAt: new Date('2026-06-01T00:00:00Z') } })
    expect(await purgeCloudRuns(NOW)).toEqual({ deleted: 1 })
  })
})

describe('registerCloudAssets — 일괄 등록', () => {
  async function setup() {
    process.env.CLOUD_PROVIDER = 'aws'
    const cl = await createClass(admin, { parentId: null, name: '클라우드', code: 'CL' })
    await createAttrDef(admin, { classId: cl.id, key: 'resource_id', label: '자원 ID', type: 'text', required: false, options: null })
    await createAttrDef(admin, { classId: cl.id, key: 'provider', label: '제공자', type: 'select', required: false, options: ['AWS', 'GCP', 'Azure', '기타'] })
    await createAttrDef(admin, { classId: cl.id, key: 'region', label: '리전', type: 'text', required: false, options: null })
    await createClass(admin, { parentId: null, name: '노트북', code: 'NB' })
    await syncCloud(aws([{ id: 'i-09f8e7d6c5b4', tags: { Name: '검증 서버' } }, { id: 'analytics-raw' }]).f, vi.fn(), NOW)
    return cl
  }

  it('자원 ID 속성이 있는 분류에 재고로 등록하고, 등록한 자원은 새로 생김에서 빠진다', async () => {
    const cl = await setup()
    expect((await listCloudClasses(admin)).map((c) => c.label)).toEqual(['클라우드'])
    expect(await registerCloudAssets(admin, { classId: cl.id, resourceIds: ['i-09f8e7d6c5b4', 'no-such'] })).toEqual({ created: 1 })
    const a = await prisma.asset.findFirstOrThrow({ where: { classId: cl.id } })
    expect([a.name, a.opStatus, a.attrs]).toEqual(['검증 서버', 'IN_STOCK', { resource_id: 'i-09f8e7d6c5b4', provider: 'AWS', region: 'ap-northeast-2' }])
    expect(a.assetNo).toMatch(/CL/)
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: a.id } })
    expect([ev.type, ev.source, ev.actorId]).toEqual(['REGISTER', 'ui', 'u-admin'])
    expect((await cloudResult())!.added.map((x) => x.resourceId)).toEqual(['analytics-raw'])
    // 다시 고르면 이미 있다
    await expect(registerCloudAssets(admin, { classId: cl.id, resourceIds: ['i-09f8e7d6c5b4'] })).rejects.toThrow('이미 등록')
  })

  it('자원 ID 속성이 없는 분류 · 등록 권한 없는 사람은 막는다', async () => {
    await setup()
    const nb = await prisma.classification.findFirstOrThrow({ where: { code: 'NB' } })
    await expect(registerCloudAssets(admin, { classId: nb.id, resourceIds: ['analytics-raw'] })).rejects.toThrow(Invalid)
    await expect(registerCloudAssets(asUser('u-user'), { classId: nb.id, resourceIds: ['analytics-raw'] })).rejects.toThrow(Forbidden)
    expect(canSeeCloudCheck(asUser('u-user'))).toBe(false)
    expect(await prisma.asset.count()).toBe(0)
  })
})
