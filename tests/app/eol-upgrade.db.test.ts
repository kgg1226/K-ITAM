// 지원 종료 OS 기기의 업그레이드 가능 여부 자동 판정(03-decisions 13-366 · 리뷰 R-302). DB 를 쓰는 테스트다.
// 이 컨테이너에서는 Intune 으로 나갈 수 없어 응답을 고정한다 — 모양은 Graph v1.0 managedDevices · metricDevices 문서의 응답 예시,
// 일련번호 · 모델 · 자격은 지어낸 값이다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { collectEndpoints, EndpointHttpError, type EndpointFetch } from '@/core/app/endpoint'
import { registerAsset } from '@/modules/lifecycle/service'
import { confirmEol, countRecheckToday, listEolAssets, upsertHwSupport } from '@/modules/eol/service'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const ENV = { INTUNE_TENANT_ID: 'tenant-example', INTUNE_CLIENT_ID: 'client-example', INTUNE_CLIENT_SECRET: 'test-secret-not-real-302' }
const T = kstToday()
const shift = (n: number) => { const d = new Date(`${T}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10) }
const NOW = new Date()

type Up = { serialNumber: string; upgradeEligibility?: string } & Record<string, unknown>

/** managedDevices 는 OS 를 10 22H2 그대로 주고, metricDevices 는 `ups` 를 준다. `upFail` 이면 업그레이드 요청만 실패 */
function intune(serials: string[], ups: Up[], opts: { upFail?: boolean; tokenFail?: boolean } = {}) {
  const asked: { url: string; method: string }[] = []
  const f: EndpointFetch = vi.fn(async (req) => {
    asked.push({ url: req.url, method: req.method })
    if (req.url.includes('/oauth2/v2.0/token')) {
      if (opts.tokenFail) throw new EndpointHttpError(401)
      return { access_token: 'tok-example' }
    }
    if (req.url.includes('/managedDevices')) {
      return { value: serials.map((s) => ({ serialNumber: s, operatingSystem: 'Windows', osVersion: '10.0.19045.5000', isEncrypted: true, complianceState: 'compliant' })) }
    }
    if (opts.upFail) throw new EndpointHttpError(403)
    if (req.url.endsWith('/metricDevices?$top=100')) return { value: ups }
    if (req.url.endsWith('userExperienceAnalyticsWorkFromAnywhereMetrics')) return { value: [{ id: 'allDevices' }] }
    throw new Error(`모르는 주소 ${req.url}`)
  })
  return { f, asked }
}

const pc = async (serial: string, model = 'Nova T14') => {
  const { id } = await registerAsset(admin, {
    name: '노트북', serial, classId: null, attrs: {}, model,
    osProduct: 'windows', osRelease: '10-22h2', osEdition: '', warrantyUntil: null, eolUntil: null,
  })
  return prisma.asset.findUniqueOrThrow({ where: { id } })
}

beforeEach(async () => {
  await cleanDb()
  vi.spyOn(log, 'warn').mockImplementation((() => {}) as never)
  Object.assign(process.env, ENV)
  process.env.ENDPOINT_PROVIDER = 'intune'
  const eol = (release: string, label: string, day: string) => prisma.osEol.create({
    data: { product: 'windows', release, edition: '', label, eolDate: new Date(`${day}T00:00:00Z`), policyLink: 'https://learn.microsoft.com/windows/release-health/' },
  })
  await eol('10-22h2', '10 22H2', shift(-30))
  await eol('11-24h2', '11 24H2', shift(365))
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of [...Object.keys(ENV), 'ENDPOINT_PROVIDER']) delete process.env[k]
})
afterAll(async () => { await cleanDb(); await prisma.$disconnect() })

const byNo = async () => Object.fromEntries((await listEolAssets(admin)).rows.map((r) => [r.assetNo, r]))

describe('기기 값 판정 — 하루 수집', () => {
  it('기기 값이 모델 값보다 앞서고, 값 없는 기기는 모델 값 · 그것도 없으면 보류, 원장에 없는 일련번호는 무시', async () => {
    const a = await pc('EXW-3001')                 // capable, 모델 값은 교체(상위 OS 도 끝남)
    const b = await pc('EXW-3002')                 // notCapable — 이유 셋
    const c = await pc('EXW-3003')                 // unknown → 모델 값
    const d = await pc('EXW-3004', 'Orbit X1')     // 값 없음 · 모델 미등록 → 보류
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 10-22h2' })
    const { f, asked } = intune(['EXW-3001', 'EXW-3002', 'EXW-3003', 'EXW-3004'], [
      { serialNumber: 'EXW-3001', upgradeEligibility: 'capable' },
      { serialNumber: 'EXW-3002', upgradeEligibility: 'notCapable', tpmCheckFailed: true, processorSpeedCheckFailed: true, processorFamilyCheckFailed: true, ramCheckFailed: true, osCheckFailed: false },
      { serialNumber: 'EXW-3003', upgradeEligibility: 'unknown', ramCheckFailed: true },
      { serialNumber: 'EXW-9999', upgradeEligibility: 'notCapable', tpmCheckFailed: true },
    ])
    expect(await collectEndpoints(f, vi.fn(async () => {}), NOW)).toMatchObject({ ok: true, matched: 4, unmatched: 0 })
    // Graph 쪽은 모두 GET — 토큰 끝점만 POST
    expect(asked.filter((x) => x.method !== 'GET').map((x) => x.url)).toEqual([expect.stringContaining('/oauth2/v2.0/token')])

    const rows = await byNo()
    const day = kstToday(NOW)
    expect(rows[a.assetNo]).toMatchObject({ verdict: 'UPGRADE', source: 'DEVICE', sourceDay: day, reasons: [] })
    expect(rows[b.assetNo]).toMatchObject({ verdict: 'REPLACE', source: 'DEVICE', reasons: ['RAM', 'PROCESSOR', 'TPM'] })
    expect(rows[c.assetNo]).toMatchObject({ verdict: 'REPLACE', source: 'MODEL', sourceDay: null, reasons: [] })
    expect(rows[d.assetNo]).toMatchObject({ verdict: 'HOLD', source: null, reasons: [] })
    expect((await listEolAssets(admin)).summary).toMatchObject({ upgrade: 1, replace: 2, hold: 1 })
    // 원장에 없는 기기는 어디에도 적지 않는다
    expect(await prisma.endpointStatus.count()).toBe(4)
    expect((await prisma.endpointStatus.findUniqueOrThrow({ where: { assetId: d.id } })).upgradeAt).toBeNull()
  })

  it('판정이 바뀌면(교체 → 업그레이드) 확인이 "재확인 필요" 로 돌아간다', async () => {
    const a = await pc('EXW-3101')
    await collectEndpoints(intune(['EXW-3101'], [{ serialNumber: 'EXW-3101', upgradeEligibility: 'notCapable', tpmCheckFailed: true }]).f, vi.fn(async () => {}), NOW)
    await confirmEol(admin, { assetId: a.id })
    expect((await byNo())[a.assetNo]).toMatchObject({ verdict: 'REPLACE', needsRecheck: false })
    expect((await byNo())[a.assetNo]!.confirmedAt).not.toBeNull()

    await collectEndpoints(intune(['EXW-3101'], [{ serialNumber: 'EXW-3101', upgradeEligibility: 'capable' }]).f, vi.fn(async () => {}), NOW)
    const r = (await byNo())[a.assetNo]!
    expect(r).toMatchObject({ verdict: 'UPGRADE', needsRecheck: true, recheckVerdict: true, confirmedAt: null })
    // 대시보드 오늘 할 일 "재확인 필요"(13-376 ④ · 리뷰 R-308) — 같은 판정으로 세고 사유는 "판정 변경"
    expect(await countRecheckToday(admin)).toEqual({ count: 1, reasons: ['VERDICT'] })
  })

  it('업그레이드 요청만 실패한 날은 판정 그대로 — 보안 상태 수집은 성공으로 남는다', async () => {
    const a = await pc('EXW-3201')
    await collectEndpoints(intune(['EXW-3201'], [{ serialNumber: 'EXW-3201', upgradeEligibility: 'notCapable', storageCheckFailed: true }]).f, vi.fn(async () => {}), NOW)
    const before = await prisma.endpointStatus.findUniqueOrThrow({ where: { assetId: a.id } })
    const later = new Date(NOW.getTime() + 86_400_000)
    expect(await collectEndpoints(intune(['EXW-3201'], [], { upFail: true }).f, vi.fn(async () => {}), later)).toMatchObject({ ok: true })
    const after = await prisma.endpointStatus.findUniqueOrThrow({ where: { assetId: a.id } })
    expect([after.upgradeEligibility, after.upgradeFailed, after.upgradeAt?.toISOString()]).toEqual(['notCapable', ['storageCheckFailed'], before.upgradeAt?.toISOString()])
    expect(after.collectedAt.toISOString()).toBe(later.toISOString())
    expect((await byNo())[a.assetNo]).toMatchObject({ verdict: 'REPLACE', source: 'DEVICE', reasons: ['STORAGE'] })
  })

  it('수집 전체가 실패한 날도 판정 그대로', async () => {
    const a = await pc('EXW-3301')
    await collectEndpoints(intune(['EXW-3301'], [{ serialNumber: 'EXW-3301', upgradeEligibility: 'capable' }]).f, vi.fn(async () => {}), NOW)
    expect(await collectEndpoints(intune([], [], { tokenFail: true }).f, vi.fn(async () => {}), NOW)).toMatchObject({ ok: false, reason: 'AUTH' })
    expect((await byNo())[a.assetNo]).toMatchObject({ verdict: 'UPGRADE', source: 'DEVICE' })
  })

  it('29일 넘게 활동하지 않아 unknown 이 된 다음 날부터 모델 값으로 판정한다', async () => {
    const a = await pc('EXW-3401')
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    await collectEndpoints(intune(['EXW-3401'], [{ serialNumber: 'EXW-3401', upgradeEligibility: 'notCapable', tpmCheckFailed: true }]).f, vi.fn(async () => {}), NOW)
    expect((await byNo())[a.assetNo]).toMatchObject({ verdict: 'REPLACE', source: 'DEVICE' })
    await collectEndpoints(intune(['EXW-3401'], [{ serialNumber: 'EXW-3401', upgradeEligibility: 'unknown' }]).f, vi.fn(async () => {}), NOW)
    expect((await byNo())[a.assetNo]).toMatchObject({ verdict: 'UPGRADE', source: 'MODEL', reasons: [] })
  })
})

describe('연동이 Intune 이 아니면 예전과 같다', () => {
  it('공급자를 끄면 남은 기기 값을 쓰지 않고 출처도 없다 — OS 가 같으면 판정이 달라도 확인 그대로', async () => {
    const a = await pc('EXW-3501')
    await upsertHwSupport(admin, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
    await collectEndpoints(intune(['EXW-3501'], [{ serialNumber: 'EXW-3501', upgradeEligibility: 'notCapable', tpmCheckFailed: true }]).f, vi.fn(async () => {}), NOW)
    await confirmEol(admin, { assetId: a.id })
    delete process.env.ENDPOINT_PROVIDER
    const r = (await byNo())[a.assetNo]!
    expect(r).toMatchObject({ verdict: 'UPGRADE', source: null, sourceDay: null, reasons: [], needsRecheck: false })
    expect(r.confirmedAt).not.toBeNull()
    expect(r).not.toHaveProperty('recheckVerdict')
  })

  it('Jamf Pro 는 업그레이드 값을 읽지 않는다', async () => {
    process.env.ENDPOINT_PROVIDER = 'jamf'
    Object.assign(process.env, { JAMF_URL: 'https://jamf.example.com', JAMF_CLIENT_ID: 'jamf-client', JAMF_CLIENT_SECRET: 'test-secret-not-real-302' })
    const a = await pc('EXM-3601')
    const asked: string[] = []
    const f: EndpointFetch = vi.fn(async (req) => {
      asked.push(req.url)
      if (req.url.endsWith('/api/oauth/token')) return { access_token: 'tok-example' }
      return { results: [{ hardware: { serialNumber: 'EXM-3601' }, operatingSystem: { name: 'macOS', version: '15.2' } }], totalCount: 1 }
    })
    expect(await collectEndpoints(f, vi.fn(async () => {}), NOW)).toMatchObject({ ok: true })
    expect(asked.some((u) => u.includes('graph.microsoft.com'))).toBe(false)
    expect((await prisma.endpointStatus.findUniqueOrThrow({ where: { assetId: a.id } })).upgradeAt).toBeNull()
    for (const k of ['JAMF_URL', 'JAMF_CLIENT_ID', 'JAMF_CLIENT_SECRET']) delete process.env[k]
  })
})

describe('Windows 빌드 번호(flows/eol "Windows 빌드 번호", 13-419 · 리뷰 R-375)', () => {
  it('11 24H2 로 등록한 PC 가 빌드 26300 을 받으면 11 26H2 로 변경되고 지원 종료 목록에서 제외된다', async () => {
    await prisma.osEol.updateMany({ where: { product: 'windows', release: '11-24h2', edition: '' }, data: { eolDate: new Date(`${shift(-10)}T00:00:00Z`) } })
    await prisma.osEol.create({
      data: { product: 'windows', release: '11-26h2', edition: '', label: '11 26H2', eolDate: new Date(`${shift(700)}T00:00:00Z`), policyLink: 'https://learn.microsoft.com/windows/release-health/' },
    })
    const { id } = await registerAsset(admin, {
      name: '노트북', serial: 'EXW-3701', classId: null, attrs: {}, model: 'Nova T14',
      osProduct: 'windows', osRelease: '11-24h2', osEdition: '', warrantyUntil: null, eolUntil: null,
    })
    const a = await prisma.asset.findUniqueOrThrow({ where: { id } })
    expect((await byNo())[a.assetNo]).toBeDefined()

    const f: EndpointFetch = vi.fn(async (req) => {
      if (req.url.includes('/oauth2/v2.0/token')) return { access_token: 'tok-example' }
      if (req.url.includes('/managedDevices')) {
        return { value: [{ serialNumber: 'EXW-3701', operatingSystem: 'Windows', osVersion: '10.0.26300.10253', isEncrypted: true, complianceState: 'compliant' }] }
      }
      return { value: [] }
    })
    await collectEndpoints(f, vi.fn(async () => {}), NOW)
    expect((await prisma.asset.findUniqueOrThrow({ where: { id } })).osRelease).toBe('11-26h2')
    expect((await byNo())[a.assetNo]).toBeUndefined()
  })
})
