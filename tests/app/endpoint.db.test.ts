// PC 보안 상태 매일 수집(03-decisions 13-278 · 리뷰 R-231). DB 를 쓰는 테스트다.
// 이 컨테이너에서는 관리 프로그램으로 나갈 수 없으므로 응답을 고정한다. 응답 칸 이름은 공개 문서(managedDevice · computers-inventory) 기준,
// 일련번호 · 주소 · 자격은 지어낸 값이다(example.com).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { collectEndpoints, purgeEndpointRuns, type EndpointFetch, EndpointHttpError } from '@/core/app/endpoint'
import { countNoncompliant, endpointHiddenAttrKeys, endpointIntegration, endpointStatusOf } from '@/core/app/endpoint/read'
import { cleanDb } from '../db/clean'

const SECRET = 'test-secret-not-real-7f3a'
const NOW = new Date('2026-12-20T06:00:00+09:00')
const ENV = {
  INTUNE_TENANT_ID: 'tenant-example', INTUNE_CLIENT_ID: 'client-example', INTUNE_CLIENT_SECRET: SECRET,
  JAMF_URL: 'https://jamf.example.com', JAMF_CLIENT_ID: 'jamf-client', JAMF_CLIENT_SECRET: SECRET,
}

function intune(devices: Record<string, unknown>[], opts: { tokenStatus?: number; pages?: 2 } = {}) {
  const asked: { url: string; auth?: string; body?: string }[] = []
  const f: EndpointFetch = vi.fn(async (req) => {
    asked.push({ url: req.url, auth: req.headers.authorization, body: req.body })
    if (req.url.includes('/oauth2/v2.0/token')) {
      if (opts.tokenStatus) throw new EndpointHttpError(opts.tokenStatus)
      return { access_token: 'tok-example', token_type: 'Bearer' }
    }
    if (opts.pages === 2 && !req.url.includes('skiptoken')) {
      return { value: devices.slice(0, 1), '@odata.nextLink': 'https://graph.microsoft.com/v1.0/deviceManagement/managedDevices?$skiptoken=p2' }
    }
    return { value: opts.pages === 2 ? devices.slice(1) : devices }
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
  Object.assign(process.env, ENV)
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of [...Object.keys(ENV), 'ENDPOINT_PROVIDER']) delete process.env[k]
})

const asset = (serial: string, data: Record<string, unknown> = {}) =>
  prisma.asset.create({ data: { assetNo: `NB-${serial}`, name: '업무용 노트북', serial, opStatus: 'IN_USE', ...data } })

describe('collectEndpoints — Intune', () => {
  it('공급자가 없으면 아무것도 하지 않고 줄도 없다', async () => {
    const a = await asset('EXW-1001')
    const { f } = intune([])
    expect(await collectEndpoints(f, vi.fn(), NOW)).toEqual({ skipped: 'no-provider' })
    expect(f).not.toHaveBeenCalled()
    expect(await endpointStatusOf(a.id, NOW)).toBeNull()
    expect(endpointHiddenAttrKeys()).toEqual([])
    expect(await endpointIntegration(NOW)).toEqual({ state: 'NONE' })
  })

  it('일련번호로 맞춰 보안 상태 · OS 칸 · 자산 이력을 쓰고, 원장에 없는 기기는 건수만 남긴다', async () => {
    process.env.ENDPOINT_PROVIDER = 'intune'
    const a = await asset('exw-1001', { osProduct: 'windows', osRelease: '10-22h2', osEdition: 'pro' })
    const b = await asset('EXW-1002', { osProduct: 'windows', osRelease: '11-24h2' })
    const { f, asked } = intune([
      { serialNumber: 'EXW-1001', operatingSystem: 'Windows', osVersion: '10.0.26100.2605', isEncrypted: true, complianceState: 'compliant', lastSyncDateTime: '2026-12-19T22:00:00Z' },
      { serialNumber: 'EXW-1002', operatingSystem: 'Windows', osVersion: '10.0.26100.1', isEncrypted: false, complianceState: 'noncompliant', lastSyncDateTime: '2026-08-01T00:00:00Z' },
      { serialNumber: 'EXW-9999', operatingSystem: 'Windows', osVersion: '10.0.26100.1', isEncrypted: true, complianceState: 'compliant' },
    ], { pages: 2 })
    expect(await collectEndpoints(f, vi.fn(), NOW)).toEqual({ ok: true, devices: 3, matched: 2, changed: 2, noncompliant: 1, unmatched: 1 })
    // 두 쪽을 읽었고, 다음 쪽에도 토큰을 실었다. 자격은 토큰 요청 본문에만
    expect(asked.filter((x) => x.url.startsWith('https://graph.microsoft.com/v1.0/deviceManagement/managedDevices')).length).toBe(2)
    expect(asked[0]!.body).toContain('grant_type=client_credentials')

    const after = await prisma.asset.findUniqueOrThrow({ where: { id: a.id } })
    expect([after.osProduct, after.osRelease, after.osEdition, after.version]).toEqual(['windows', '11-24h2', 'pro', a.version + 1])
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: a.id, type: 'ENDPOINT_SYNC' } })
    expect([ev.source, ev.actorId, (ev.before as { osRelease: string }).osRelease, (ev.after as { osRelease: string; encrypted: boolean }).osRelease, (ev.after as { encrypted: boolean }).encrypted]).toEqual(['system', null, '10-22h2', '11-24h2', true])
    // OS 가 같으면 OS 칸은 그대로 — 처음 받은 상세 버전만 적는다(13-444 · R-414)
    const bAfter = await prisma.asset.findUniqueOrThrow({ where: { id: b.id } })
    expect([bAfter.osRelease, bAfter.osDetail, bAfter.version]).toEqual(['11-24h2', '26100.1', b.version + 1])
    expect(await prisma.assetEvent.count({ where: { assetId: b.id, type: 'ENDPOINT_SYNC' } })).toBe(1)

    expect(await endpointStatusOf(a.id, NOW)).toMatchObject({ encrypted: true, compliant: true, lastSeenDay: '2026-12-20', stale: false })
    expect(await endpointStatusOf(b.id, NOW)).toMatchObject({ encrypted: false, compliant: false, stale: true })
    expect(await countNoncompliant()).toBe(1)
    expect(endpointHiddenAttrKeys()).toEqual(['disk_enc'])
    // 원장에 없는 기기의 일련번호는 어디에도 적지 않는다
    const run = await prisma.endpointCollectRun.findFirstOrThrow()
    expect(JSON.stringify(run)).not.toContain('EXW-9999')
    expect(await endpointIntegration(NOW)).toEqual({ state: 'OK', provider: 'INTUNE', lastOkAt: NOW.toISOString() })
  })

  it('두 번 돌아도 같다 — 바뀐 것이 없으면 이력을 더 남기지 않는다', async () => {
    process.env.ENDPOINT_PROVIDER = 'intune'
    const a = await asset('EXW-1001', { osProduct: 'windows', osRelease: '11-24h2' })
    const { f } = intune([{ serialNumber: 'EXW-1001', operatingSystem: 'Windows', osVersion: '10.0.26100.2605', isEncrypted: true, complianceState: 'compliant' }])
    await collectEndpoints(f, vi.fn(), NOW)
    expect(await collectEndpoints(f, vi.fn(), NOW)).toMatchObject({ ok: true, changed: 0 })
    expect(await prisma.assetEvent.count({ where: { assetId: a.id } })).toBe(1)
  })

  it('폐기 자산 · 모르는 OS 빌드는 건드리지 않는다', async () => {
    process.env.ENDPOINT_PROVIDER = 'intune'
    await asset('EXW-1003', { opStatus: 'DISPOSED' })
    const c = await asset('EXW-1004', { osProduct: 'windows', osRelease: '11-24h2' })
    const { f } = intune([
      { serialNumber: 'EXW-1003', operatingSystem: 'Windows', osVersion: '10.0.26100.1', isEncrypted: true, complianceState: 'compliant' },
      { serialNumber: 'EXW-1004', operatingSystem: 'Windows', osVersion: '10.0.99999.1', isEncrypted: true, complianceState: 'compliant' },
    ])
    expect(await collectEndpoints(f, vi.fn(), NOW)).toMatchObject({ matched: 1, unmatched: 1 })
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: c.id } })).osRelease).toBe('11-24h2')
  })

  it('자격이 거절되면 까닭 코드만 남기고 경보 한 줄 — 자격 값은 로그 · 경보 · 기록 어디에도 없다', async () => {
    process.env.ENDPOINT_PROVIDER = 'intune'
    const alert = vi.fn(async () => {})
    const { f } = intune([], { tokenStatus: 401 })
    expect(await collectEndpoints(f, alert, NOW)).toEqual({ ok: false, reason: 'AUTH' })
    expect(alert).toHaveBeenCalledWith('[K-ITAM] PC 보안 상태 수집 실패 — INTUNE · AUTH · 2026-12-20')
    const run = await prisma.endpointCollectRun.findFirstOrThrow()
    expect([run.ok, run.failReason]).toEqual([false, 'AUTH'])
    const everything = [...said, JSON.stringify(alert.mock.calls), JSON.stringify(run)].join('\n')
    expect(everything).not.toContain(SECRET)
    expect(everything).not.toContain('tenant-example')
  })

  it('값이 비면 CONFIG, 응답 모양이 다르면 PARSE', async () => {
    process.env.ENDPOINT_PROVIDER = 'intune'
    delete process.env.INTUNE_CLIENT_SECRET
    expect(await collectEndpoints(intune([]).f, vi.fn(async () => {}), NOW)).toEqual({ ok: false, reason: 'CONFIG' })
    process.env.INTUNE_CLIENT_SECRET = SECRET
    const bad: EndpointFetch = async (req) => (req.url.includes('token') ? { access_token: 't' } : { unexpected: true })
    expect(await collectEndpoints(bad, vi.fn(async () => {}), NOW)).toEqual({ ok: false, reason: 'PARSE' })
  })

  it('실패가 이어지면 외부 연동 줄은 첫 실패부터 센 날수 — 2일 넘으면 주황', async () => {
    process.env.ENDPOINT_PROVIDER = 'intune'
    await prisma.endpointCollectRun.createMany({ data: [
      { provider: 'INTUNE', ok: true, startedAt: new Date('2026-12-15T06:00:00+09:00') },
      { provider: 'INTUNE', ok: false, failReason: 'HTTP', startedAt: new Date('2026-12-17T06:00:00+09:00') },
      { provider: 'INTUNE', ok: false, failReason: 'HTTP', startedAt: new Date('2026-12-18T06:00:00+09:00') },
    ] })
    expect(await endpointIntegration(new Date('2026-12-19T09:00:00+09:00'))).toMatchObject({ state: 'FAILING', days: 2, warn: false })
    expect(await endpointIntegration(new Date('2026-12-20T09:00:00+09:00'))).toMatchObject({ state: 'FAILING', days: 3, warn: true })
  })
})

describe('collectEndpoints — Jamf Pro', () => {
  it('쪽을 넘기며 읽고 FileVault 상태로 암호화를 적는다', async () => {
    process.env.ENDPOINT_PROVIDER = 'jamf'
    const m = await asset('EXM-2001', { osProduct: 'macos', osRelease: '14' })
    const pages: string[] = []
    const f: EndpointFetch = async (req) => {
      if (req.url === 'https://jamf.example.com/api/oauth/token') return { access_token: 'jamf-tok' }
      expect(new URL(req.url).pathname).toBe('/api/v4/computers-inventory')
      pages.push(new URL(req.url).searchParams.get('page')!)
      const page = Number(new URL(req.url).searchParams.get('page'))
      const all = Array.from({ length: 101 }, (_, i) => ({
        hardware: { serialNumber: i === 0 ? 'EXM-2001' : `EXM-X${i}` }, general: { lastContact: '2026-12-19T01:00:00Z' },
        operatingSystem: { name: 'macOS', version: '15.2' },
        diskEncryption: { bootPartitionEncryptionDetails: { partitionFileVault2State: i === 0 ? 'NOT_ENCRYPTED' : 'ENCRYPTED' } },
      }))
      return { totalCount: 101, results: all.slice(page * 100, page * 100 + 100) }
    }
    expect(await collectEndpoints(f, vi.fn(), NOW)).toEqual({ ok: true, devices: 101, matched: 1, changed: 1, noncompliant: 1, unmatched: 100 })
    expect(pages).toEqual(['0', '1'])
    expect((await prisma.asset.findUniqueOrThrow({ where: { id: m.id } })).osRelease).toBe('15')
    expect(await endpointStatusOf(m.id, NOW)).toMatchObject({ encrypted: false, compliant: null })
    expect((await prisma.endpointStatus.findUniqueOrThrow({ where: { assetId: m.id } })).lastSeenAt?.toISOString()).toBe('2026-12-19T01:00:00.000Z')
  })

  it('JAMF_URL 이 https 가 아니면 CONFIG — 자격을 평문으로 보내지 않는다', async () => {
    process.env.ENDPOINT_PROVIDER = 'jamf'
    process.env.JAMF_URL = 'http://jamf.example.com'
    const f = vi.fn()
    expect(await collectEndpoints(f, vi.fn(async () => {}), NOW)).toEqual({ ok: false, reason: 'CONFIG' })
    expect(f).not.toHaveBeenCalled()
  })
})

describe('purgeEndpointRuns', () => {
  it('1년 지난 실행 기록만 지운다', async () => {
    await prisma.endpointCollectRun.createMany({ data: [
      { provider: 'INTUNE', ok: true, startedAt: new Date('2025-12-19T06:00:00+09:00') },
      { provider: 'INTUNE', ok: true, startedAt: new Date('2025-12-20T06:00:00+09:00') },
    ] })
    expect(await purgeEndpointRuns(NOW)).toEqual({ deleted: 1 })
  })
})
