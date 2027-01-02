// OS 상세 버전(03-decisions 13-444 · 리뷰 R-414). DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 수집 응답은 고정한다(endpoint.db.test 와 같은 꼴). 일련번호 · 주소는 지어낸 값이다(example.com).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { cleanDb } from '../db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { toCsv } from '@/core/domain/csv/write'
import { kstToday } from '@/core/domain/day'
import { collectEndpoints, type EndpointFetch } from '@/core/app/endpoint'
import { getAsset, registerAsset, updateAsset } from '@/modules/lifecycle/service'
import { countOsDetailNone, listAssetsAsOf } from '@/modules/lifecycle/reads'
import { applyImport, createImport, getImportPreview, revertImport } from '@/modules/integrity/service'
import { ROUNDTRIP } from '@/modules/integrity/rules'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'

const admin: Ctx = asCtx('u-osd-admin', OLD_ADMIN)
/** 가져오기 취소는 최고 관리자만(07-permissions) */
const su: Ctx = asSuper('u-osd-su')
const NOW = new Date('2026-12-20T06:00:00+09:00')
const ENV = { INTUNE_TENANT_ID: 'tenant-example', INTUNE_CLIENT_ID: 'client-example', INTUNE_CLIENT_SECRET: 'test-secret-not-real', ENDPOINT_PROVIDER: 'intune' }

function intune(devices: Record<string, unknown>[]): EndpointFetch {
  return async (req) => (req.url.includes('/oauth2/v2.0/token') ? { access_token: 'tok-example' } : { value: devices })
}
const win = (serial: string, osVersion: string) => ({ serialNumber: serial, operatingSystem: 'Windows', osVersion, isEncrypted: true, complianceState: 'compliant' })

beforeEach(async () => {
  await cleanDb()
  for (const level of ['info', 'warn', 'error', 'debug'] as const) vi.spyOn(log, level).mockImplementation((() => {}) as never)
  Object.assign(process.env, ENV)
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of Object.keys(ENV)) delete process.env[k]
})
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const asset = (serial: string, data: Record<string, unknown> = {}) =>
  prisma.asset.create({ data: { assetNo: `NB-${serial}`, name: '업무용 노트북', serial, opStatus: 'IN_USE', osProduct: 'windows', osRelease: '11-24h2', ...data } })
const row = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id } })
const day = (d: Date | null) => d?.toISOString().slice(0, 10) ?? null

describe('수집 — OS 상세 버전', () => {
  it('처음 수집하면 기록일과 함께 적고, 같은 값을 다시 수집하면 기록일 · 이력이 그대로다', async () => {
    const a = await asset('EXW-3001')
    await collectEndpoints(intune([win('EXW-3001', '10.0.26100.2605')]), vi.fn(), NOW)
    const first = await row(a.id)
    expect([first.osDetail, day(first.osDetailAt)]).toEqual(['26100.2605', '2026-12-20'])
    const events = await prisma.assetEvent.count({ where: { assetId: a.id } })

    expect(await collectEndpoints(intune([win('EXW-3001', '10.0.26100.2605')]), vi.fn(), new Date('2026-12-22T06:00:00+09:00'))).toMatchObject({ changed: 0 })
    const again = await row(a.id)
    expect([again.osDetail, day(again.osDetailAt), again.version]).toEqual(['26100.2605', '2026-12-20', first.version])
    expect(await prisma.assetEvent.count({ where: { assetId: a.id } })).toBe(events)

    // 업데이트가 설치되면 값과 기록일이 바뀌고 이력에 남는다
    await collectEndpoints(intune([win('EXW-3001', '10.0.26100.3037')]), vi.fn(), new Date('2026-12-23T06:00:00+09:00'))
    const next = await row(a.id)
    expect([next.osDetail, day(next.osDetailAt)]).toEqual(['26100.3037', '2026-12-23'])
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: a.id, type: 'ENDPOINT_SYNC' }, orderBy: { seq: 'desc' } })
    expect([(ev.before as { osDetail: string }).osDetail, (ev.after as { osDetail: string }).osDetail]).toEqual(['26100.2605', '26100.3037'])
  })

  it('빌드 표에 없는 Windows 빌드도 상세 버전은 적는다 — OS 버전 칸은 그대로', async () => {
    const a = await asset('EXW-3002')
    await collectEndpoints(intune([win('EXW-3002', '10.0.99999.1')]), vi.fn(), NOW)
    const after = await row(a.id)
    expect([after.osRelease, after.osDetail]).toEqual(['11-24h2', '99999.1'])
  })

  it('수집한 값이 없으면 사람이 적은 값을 유지한다', async () => {
    const a = await asset('EXW-3003', { osDetail: '26100.1742', osDetailAt: new Date('2026-11-02') })
    await collectEndpoints(intune([{ serialNumber: 'EXW-3003', operatingSystem: 'Windows', isEncrypted: true, complianceState: 'compliant' }]), vi.fn(), NOW)
    const after = await row(a.id)
    expect([after.osDetail, day(after.osDetailAt)]).toEqual(['26100.1742', '2026-11-02'])
  })

  it('수집한 값과 같으면 상세에 "자동" 표시 근거(수집일)를 준다 — 사람이 다른 값을 적으면 없다', async () => {
    const a = await asset('EXW-3004')
    await collectEndpoints(intune([win('EXW-3004', '10.0.26100.2605')]), vi.fn(), NOW)
    const d = await getAsset(admin, a.id)
    expect([d.osDetail, d.osDetailAt, d.osDetailAuto]).toEqual(['26100.2605', '2026-12-20', '2026-12-20'])
    await prisma.asset.update({ where: { id: a.id }, data: { osDetail: '26100.9999' } })
    expect((await getAsset(admin, a.id)).osDetailAuto).toBeNull()
  })

  it('5,000대 첫 수집이 트랜잭션 한도(120초) 안에 끝난다', async () => {
    const n = 5000
    await prisma.asset.createMany({ data: Array.from({ length: n }, (_, i) => ({
      assetNo: `NB-S${i}`, name: '업무용 노트북', serial: `EXW-S${i}`, opStatus: 'IN_USE', osProduct: 'windows', osRelease: '11-24h2',
    })) })
    const devices = Array.from({ length: n }, (_, i) => win(`EXW-S${i}`, `10.0.26100.${1000 + (i % 50)}`))
    const started = performance.now()
    expect(await collectEndpoints(intune(devices), vi.fn(), NOW)).toMatchObject({ ok: true, matched: n, changed: n })
    const ms = performance.now() - started
    expect(ms).toBeLessThan(120_000)
    expect(await prisma.asset.count({ where: { osDetail: null } })).toBe(0)
  }, 180_000)
})

describe('등록 · 수정 — OS 상세 버전', () => {
  it('Windows 는 앞의 "10.0." 을 빼고 적고, 값이 바뀔 때만 기록일을 오늘로', async () => {
    const a = await registerAsset(admin, {
      name: '노트북 D-01', serial: null, classId: null, attrs: {}, model: null,
      osProduct: 'windows', osRelease: '11-24h2', osEdition: null, osDetail: ' 10.0.26100.2605 ', warrantyUntil: null, eolUntil: null,
    })
    const r1 = await row(a.id)
    expect([r1.osDetail, day(r1.osDetailAt)]).toEqual(['26100.2605', kstToday()])
    // 칸을 비우면 기록일도 함께 지운다(검사 제약)
    await updateAsset(admin, {
      id: a.id, version: r1.version, name: '노트북 D-01', serial: null, classId: null, attrs: {}, model: null,
      osProduct: 'windows', osRelease: '11-24h2', osEdition: null, osDetail: '', warrantyUntil: null, eolUntil: null,
    })
    const r2 = await row(a.id)
    expect([r2.osDetail, r2.osDetailAt]).toEqual([null, null])
    expect(await countOsDetailNone(admin)).toBe(1)
  })
})

describe('CSV — OS 상세 버전', () => {
  const HEAD = ['자산번호', '이름', 'OS', 'OS 버전', 'OS 상세 버전', 'OS 상세 버전 기록일']
  const file = (rows: string[][]) => new TextEncoder().encode(toCsv(HEAD, rows))
  async function upload(rows: string[][]) { return (await createImport(admin, { filename: 'assets.csv', bytes: file(rows) })).id }

  it('내보낸 값 그대로는 "그대로", 끝자리 0 이 빠진 값은 기존 값 유지, 바꾼 값은 적용 뒤 취소하면 둘 다 복원', async () => {
    const a = await asset('EXW-3101', { assetNo: 'NB-3101', osDetail: '26100.2610', osDetailAt: new Date('2026-11-02') })
    const keep = await getImportPreview(admin, await upload([['NB-3101', '업무용 노트북', 'Windows', '11 24H2', '26100.2610', '2026-11-02']]))
    expect(keep.counts).toMatchObject({ unchanged: 1, updated: 0, error: 0 })

    const lost = await getImportPreview(admin, await upload([['NB-3101', '업무용 노트북', 'Windows', '11 24H2', '26100.261', '2026-11-02']]))
    expect(lost.counts).toMatchObject({ unchanged: 1, updated: 0 })
    expect(lost.rows[0]!.notes).toEqual([ROUNDTRIP.keptTrailing('OS 상세 버전')])

    const id = await upload([['NB-3101', '업무용 노트북', 'Windows', '11 24H2', '10.0.26100.3037', '2026-11-02']])
    const p = await getImportPreview(admin, id)
    expect(p.counts).toMatchObject({ updated: 1 })
    expect(p.rows[0]!.changes.map((c) => c.field)).toEqual(['osDetail'])
    await applyImport(admin, { batchId: id, version: p.batch.version })
    const applied = await row(a.id)
    expect([applied.osDetail, day(applied.osDetailAt)]).toEqual(['26100.3037', kstToday()])

    const batch = await prisma.importBatch.findUniqueOrThrow({ where: { id } })
    await revertImport(su, { batchId: id, version: batch.version })
    const reverted = await row(a.id)
    expect([reverted.osDetail, day(reverted.osDetailAt)]).toEqual(['26100.2610', '2026-11-02'])
  })
})

describe('월말 시점 — OS 상세 버전', () => {
  it('말일 기준 목록은 그때의 상세 버전을 되살린다', async () => {
    const a = await asset('EXW-3201')
    await collectEndpoints(intune([win('EXW-3201', '10.0.26100.2605')]), vi.fn(), new Date('2026-11-20T06:00:00+09:00'))
    await collectEndpoints(intune([win('EXW-3201', '10.0.26100.3037')]), vi.fn(), new Date('2026-12-10T06:00:00+09:00'))
    // 수집 이력의 시각은 실제 실행 시각이므로 기준 시각도 두 수집 사이의 실제 시각으로 잡는다
    const evs = await prisma.assetEvent.findMany({ where: { assetId: a.id, type: 'ENDPOINT_SYNC' }, orderBy: { seq: 'asc' } })
    expect(evs.length).toBe(2)
    const cutoff = new Date((evs[0]!.occurredAt.getTime() + evs[1]!.occurredAt.getTime()) / 2)
    if (cutoff.getTime() === evs[1]!.occurredAt.getTime()) return
    const shape = (await listAssetsAsOf(admin, cutoff)).find((s) => s.id === a.id)
    expect([shape?.osDetail, shape?.osDetailAt]).toEqual(['26100.2605', '2026-11-20'])
  })
})
