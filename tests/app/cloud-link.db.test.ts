// 기존 클라우드 자산 연결 후보(03-flows 31 "자원 ID 속성" · "연결 후보" · "연결" · 03-decisions 13-313 · 리뷰 R-265). DB 를 쓰는 테스트다.
// AWS 로 나갈 수 없으므로 자원 목록은 cloud_resource 에 직접 넣고 대조 실행 기록 한 줄을 둔다. 계정 번호 · 자원 ID 는 지어낸 값이다.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cloudResult } from '@/core/app/cloud/read'
import { Conflict, Forbidden } from '@/core/domain/errors'
import { createAttrDef, createClass, runCloudResourceIdAttr } from '@/modules/classification/service'
import { dismissCloudAssetLink, linkCloudAsset, registerCloudAssets } from '@/modules/lifecycle/service'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const admin = asCtx('u-admin', OLD_ADMIN)
const NOW = new Date('2026-12-24T06:00:00+09:00')
const ACCOUNT = '111122223333'

beforeEach(async () => {
  await cleanDb()
  process.env.CLOUD_PROVIDER = 'aws'
})
afterEach(() => { delete process.env.CLOUD_PROVIDER })

/** 클라우드 템플릿을 적용한 분류(자원 ID 는 아직 없음) */
async function cloudClass() {
  const cl = await createClass(admin, { parentId: null, name: '클라우드', code: 'CL' })
  await createAttrDef(admin, { classId: cl.id, key: 'provider', label: '제공자', type: 'select', required: false, options: ['AWS', 'GCP', 'Azure', '기타'] })
  await createAttrDef(admin, { classId: cl.id, key: 'cloud_account', label: '계정 ID', type: 'text', required: false, options: null })
  await createAttrDef(admin, { classId: cl.id, key: 'region', label: '리전', type: 'text', required: false, options: null })
  return cl
}

/** 마지막 대조 목록 — 자원 ID · 이름 태그 */
async function resources(list: { id: string; name?: string; region?: string }[]) {
  await prisma.cloudResource.createMany({
    data: list.map((r) => ({
      provider: 'AWS', resourceId: r.id, arn: `arn:aws:ec2:ap-northeast-2:${ACCOUNT}:instance/${r.id}`, resourceType: 'ec2:instance',
      region: r.region ?? 'ap-northeast-2', accountId: ACCOUNT, tags: r.name ? { Name: r.name } : {}, firstSeenAt: NOW, lastSeenAt: NOW,
    })),
  })
  await prisma.cloudSyncRun.create({ data: { provider: 'AWS', startedAt: NOW, ok: true, resources: list.length, added: list.length } })
}

const asset = (classId: string, no: string, name: string, attrs: Record<string, unknown> = {}) =>
  prisma.asset.create({ data: { assetNo: no, name, classId, attrs: attrs as never } })

describe('runCloudResourceIdAttr — 자원 ID 속성 자동 추가', () => {
  it('클라우드 템플릿 분류에 자원 ID 속성을 맨 뒤에 더하고 이력을 남긴다 · 두 번째는 그대로', async () => {
    const cl = await cloudClass()
    await createClass(admin, { parentId: cl.id, name: '서버', code: 'SV' })
    expect(await runCloudResourceIdAttr()).toEqual({ added: 1 })
    const defs = await prisma.attrDef.findMany({ where: { classId: cl.id }, orderBy: { order: 'asc' } })
    expect(defs.map((d) => d.key)).toEqual(['provider', 'cloud_account', 'region', 'resource_id'])
    const log = await prisma.changeLog.findFirstOrThrow({ where: { entity: 'attr_def', entityId: defs.at(-1)!.id } })
    expect([log.type, log.source]).toEqual(['ATTR_CREATE', 'system'])
    expect(await runCloudResourceIdAttr()).toEqual({ added: 0 })
  })

  it('공급자가 없거나 표식 둘이 함께 있지 않은 분류는 건드리지 않는다', async () => {
    const other = await createClass(admin, { parentId: null, name: '서버', code: 'SR' })
    await createAttrDef(admin, { classId: other.id, key: 'region', label: '리전', type: 'text', required: false, options: null })
    await createAttrDef(admin, { classId: other.id, key: 'provider', label: '제공자', type: 'text', required: false, options: null })
    delete process.env.CLOUD_PROVIDER
    await cloudClass()
    expect(await runCloudResourceIdAttr()).toEqual({ added: 0 })
    process.env.CLOUD_PROVIDER = 'aws'
    expect(await runCloudResourceIdAttr()).toEqual({ added: 1 })
    expect(await prisma.attrDef.count({ where: { classId: other.id, key: 'resource_id' } })).toBe(0)
  })
})

describe('연결 후보 · 연결 · 다른 자원', () => {
  async function setup() {
    const cl = await cloudClass()
    await runCloudResourceIdAttr()
    const web = await asset(cl.id, 'CL-0123', 'web-01', { provider: 'AWS', region: 'ap-northeast-2' })
    await asset(cl.id, 'CL-0130', 'api')
    await asset(cl.id, 'CL-0131', 'api')
    await asset(cl.id, 'CL-0140', 'batch-07', { region: 'us-east-1' })
    await resources([{ id: 'i-0a1', name: 'web-01' }, { id: 'i-0b2', name: 'api' }, { id: 'i-0c3', name: 'batch-07' }, { id: 'i-0d4' }])
    return { cl, web }
  }

  it('결과 화면 — 하나면 후보, 둘 이상이면 수만, 리전이 다르면 없음 · 건수 줄은 후보를 따로 센다', async () => {
    const { web } = await setup()
    const r = (await cloudResult())!
    const by = new Map(r.added.map((a) => [a.resourceId, a.link]))
    expect(by.get('i-0a1')).toEqual({
      kind: 'one', assetId: web.id, assetNo: 'CL-0123', assetName: 'web-01',
      ledger: { name: 'web-01', region: 'ap-northeast-2', account: '' },
      resource: { name: 'web-01', region: 'ap-northeast-2', account: ACCOUNT },
    })
    expect(by.get('i-0b2')).toEqual({ kind: 'many', count: 2 })
    expect(by.get('i-0c3')).toBeNull()
    expect(by.get('i-0d4')).toBeNull()
    expect(r.linkCount).toBe(1)
  })

  it('[연결] — 자원 ID 를 채우고 수정 이력 한 건, 줄은 새로 생김에서 빠진다', async () => {
    const { web } = await setup()
    await linkCloudAsset(admin, { resourceId: 'i-0a1', assetId: web.id })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id: web.id } })
    expect((a.attrs as Record<string, unknown>).resource_id).toBe('i-0a1')
    const ev = await prisma.assetEvent.findMany({ where: { assetId: web.id } })
    expect(ev.map((e) => e.type)).toEqual(['FIELD_CHANGE'])
    const r = (await cloudResult())!
    expect(r.added.map((x) => x.resourceId)).not.toContain('i-0a1')
    expect(r.linkCount).toBe(0)
    // 같은 짝을 다시 누르면 — 이미 이어져 후보가 아니다
    await expect(linkCloudAsset(admin, { resourceId: 'i-0a1', assetId: web.id })).rejects.toThrow(Conflict)
  })

  it('후보가 아닌 짝은 거절하고 아무것도 바꾸지 않는다', async () => {
    const { cl } = await setup()
    const batch = await prisma.asset.findFirstOrThrow({ where: { classId: cl.id, name: 'batch-07' } })
    await expect(linkCloudAsset(admin, { resourceId: 'i-0c3', assetId: batch.id })).rejects.toThrow(Conflict)
    const api = await prisma.asset.findFirstOrThrow({ where: { classId: cl.id, name: 'api' } })
    await expect(linkCloudAsset(admin, { resourceId: 'i-0b2', assetId: api.id })).rejects.toThrow(Conflict)
    expect(await prisma.assetEvent.count()).toBe(0)
  })

  it('권한 — 자산을 등록할 수 없는 사람은 연결 · 다른 자원 모두 못 한다', async () => {
    const { web } = await setup()
    await expect(linkCloudAsset(asUser('u-user'), { resourceId: 'i-0a1', assetId: web.id })).rejects.toThrow(Forbidden)
    await expect(dismissCloudAssetLink(asUser('u-user'), { resourceId: 'i-0a1', assetId: web.id })).rejects.toThrow(Forbidden)
  })

  it('"다른 자원" — 그 짝은 다시 후보가 되지 않고 이력은 없다 · 체크가 풀려 일괄 등록할 수 있다', async () => {
    const { cl, web } = await setup()
    await dismissCloudAssetLink(admin, { resourceId: 'i-0a1', assetId: web.id })
    await dismissCloudAssetLink(admin, { resourceId: 'i-0a1', assetId: web.id })
    const r = (await cloudResult())!
    expect(r.added.find((a) => a.resourceId === 'i-0a1')!.link).toBeNull()
    expect(await prisma.assetEvent.count()).toBe(0)
    expect(await registerCloudAssets(admin, { classId: cl.id, resourceIds: ['i-0a1'] })).toEqual({ created: 1 })
  })

  it('일괄 등록은 연결 후보 자원을 서버에서도 뺀다', async () => {
    const { cl } = await setup()
    expect(await registerCloudAssets(admin, { classId: cl.id, resourceIds: ['i-0a1', 'i-0d4'] })).toEqual({ created: 1 })
    expect(await prisma.asset.count({ where: { attrs: { path: ['resource_id'], equals: 'i-0a1' } } })).toBe(0)
  })

  it('한 자산이 두 자원의 후보가 되면 둘 다 보이지 않는다', async () => {
    await cloudClass()
    await runCloudResourceIdAttr()
    const cl = await prisma.classification.findFirstOrThrow({ where: { code: 'CL' } })
    await asset(cl.id, 'CL-0200', 'twin')
    await resources([{ id: 'i-1', name: 'twin' }, { id: 'i-2', name: 'twin' }])
    const r = (await cloudResult())!
    expect(r.added.map((a) => a.link)).toEqual([null, null])
  })
})
