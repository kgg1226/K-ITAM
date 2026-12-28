// Microsoft 연결 하나(03-decisions 13-383 ③ · 리뷰 R-316, 05-operations "Microsoft 연결 하나"). DB 를 쓰는 테스트다.
// Intune(PC 보안 상태 수집) 토큰을 어느 값으로 받는지 네 경우 — `.env` 만 · 화면 값만 · 둘 다(`.env` 먼저) · Intune 다른 앱 등록.
// Microsoft 로 나갈 수 없으므로 토큰 요청 주소 · 본문만 본다. 테넌트 · 클라이언트 ID · 비밀값은 지어낸 값이다.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { collectEndpoints, intuneSetup, EndpointHttpError, type EndpointFetch } from '@/core/app/endpoint'
import { openWorkspaceConn } from '@/core/app/workspace/connection'
import {
  deleteIntuneConnection, deleteSeatConnection, listSeatConnections, runSeatSync, upsertIntuneConnection, upsertSeatConnection,
} from '@/modules/account/service'
import { asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'seat-sync', 'unlisted-apps'])
const SU = 'msconn-su'
const su: Ctx = { ...asSuper(SU), features: ON }
const NOW = new Date('2026-12-29T06:00:00+09:00')

const SHARED_SECRET = 'shared-secret-not-real-1a2b'
const SHARED = { tenantId: '11111111-2222-3333-4444-555555555555', clientId: '66666666-7777-8888-9999-00000000ab12', clientSecret: SHARED_SECRET }
const OTHER_SECRET = 'intune-secret-not-real-3c4d'
const OTHER = { tenantId: 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee', clientId: 'ffffffff-0000-1111-2222-33333333cd34', clientSecret: OTHER_SECRET }
const ENV_SECRET = 'env-secret-not-real-5e6f'
const ENV = { INTUNE_TENANT_ID: 'tenant-env-example', INTUNE_CLIENT_ID: 'client-env-example', INTUNE_CLIENT_SECRET: ENV_SECRET }

/** Graph 흉내 — 토큰 요청은 기록, managedDevices 는 `devices`(권한 없음이면 403), 시트 조회는 빈 목록 */
function graph(o: { deviceStatus?: number } = {}) {
  const tokens: { tenant: string; clientId: string | null }[] = []
  const f: EndpointFetch = vi.fn(async (req) => {
    if (req.method === 'POST') {
      tokens.push({ tenant: decodeURIComponent(req.url.split('/')[3]), clientId: new URLSearchParams(req.body).get('client_id') })
      return { access_token: 'tok-example', token_type: 'Bearer' }
    }
    if (req.url.includes('/deviceManagement/managedDevices')) {
      if (o.deviceStatus) throw new EndpointHttpError(o.deviceStatus)
      return { value: [] }
    }
    if (req.url.includes('userExperienceAnalytics')) return { value: [] }
    return { value: [] }
  })
  return { f, tokens }
}

const said: string[] = []
beforeEach(async () => {
  await cleanDb()
  said.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  process.env.ENDPOINT_PROVIDER = 'intune'
  await prisma.user.upsert({ where: { id: SU }, create: { id: SU, name: 'Microsoft 연결 테스트 최고', email: `${SU}@example.com`, role: 'SUPERADMIN' }, update: {} })
})
afterEach(() => {
  vi.restoreAllMocks()
  for (const k of [...Object.keys(ENV), 'ENDPOINT_PROVIDER', 'DATA_ENCRYPTION_KEY']) delete process.env[k]
})

const saveShared = () => upsertSeatConnection(su, { provider: 'MICROSOFT', values: SHARED, reason: '첫 연결' }, graph().f as never, NOW)
const intuneToken = async () => {
  const g = graph()
  expect(await collectEndpoints(g.f, vi.fn(async () => {}), NOW)).toMatchObject({ ok: true })
  return g.tokens
}

describe('Intune 토큰을 받는 값 — 네 경우(05-operations "Microsoft 연결 하나")', () => {
  it('① .env 값만 있으면 .env — 화면 연결 정보가 없어도 그대로 수집된다(이미 .env 로 쓰던 설치처)', async () => {
    Object.assign(process.env, ENV)
    expect(await intuneToken()).toEqual([{ tenant: ENV.INTUNE_TENANT_ID, clientId: ENV.INTUNE_CLIENT_ID }])
    expect(await intuneSetup()).toEqual({ env: true, separateHint: null })
  })

  it('② 화면 값만 있으면 Microsoft 연결 정보 — 시트 · Intune 이 같은 앱 등록으로 토큰을 받는다', async () => {
    await saveShared()
    expect(await intuneToken()).toEqual([{ tenant: SHARED.tenantId, clientId: SHARED.clientId }])
    const seat = graph()
    await runSeatSync(seat.f as never, vi.fn(async () => {}), NOW)
    expect(seat.tokens).toEqual([{ tenant: SHARED.tenantId, clientId: SHARED.clientId }])
    expect(await intuneSetup()).toEqual({ env: false, separateHint: null })
  })

  it('③ 둘 다 있으면 .env 가 먼저 — 하나라도 있으면 .env, 빈 칸이 있으면 CONFIG(화면 값으로 넘어가지 않는다)', async () => {
    await saveShared()
    Object.assign(process.env, ENV)
    expect(await intuneToken()).toEqual([{ tenant: ENV.INTUNE_TENANT_ID, clientId: ENV.INTUNE_CLIENT_ID }])
    delete process.env.INTUNE_CLIENT_SECRET
    const g = graph()
    expect(await collectEndpoints(g.f, vi.fn(async () => {}), NOW)).toEqual({ ok: false, reason: 'CONFIG' })
    expect(g.tokens).toEqual([])
  })

  it('④ Intune 다른 앱 등록 — Intune 만 그 값, 시트는 Microsoft 연결 정보 그대로. 삭제하면 다시 같은 등록', async () => {
    await saveShared()
    expect(await upsertIntuneConnection(su, { values: OTHER, reason: 'Intune 은 다른 담당 앱 등록' }, graph().f as never)).toEqual({ hint: '····cd34' })
    expect(await intuneToken()).toEqual([{ tenant: OTHER.tenantId, clientId: OTHER.clientId }])
    const seat = graph()
    await runSeatSync(seat.f as never, vi.fn(async () => {}), NOW)
    expect(seat.tokens).toEqual([{ tenant: SHARED.tenantId, clientId: SHARED.clientId }])
    expect(await intuneSetup()).toEqual({ env: false, separateHint: 'cd34' })
    // Microsoft 연결 정보를 바꿔도 다른 앱 등록은 남는다(같은 암호문)
    await upsertSeatConnection(su, { provider: 'MICROSOFT', values: { ...SHARED, clientSecret: 'rotated-not-real' }, reason: '암호 교체' }, graph().f as never, NOW)
    expect((await openWorkspaceConn('MICROSOFT')) as unknown).toMatchObject({ clientSecret: 'rotated-not-real', intune: OTHER })
    await deleteIntuneConnection(su, { reason: '같은 등록으로' })
    expect(await intuneToken()).toEqual([{ tenant: SHARED.tenantId, clientId: SHARED.clientId }])
  })

  it('모두 없으면 CONFIG — 토큰을 요청하지 않는다', async () => {
    const g = graph()
    expect(await collectEndpoints(g.f, vi.fn(async () => {}), NOW)).toEqual({ ok: false, reason: 'CONFIG' })
    expect(g.tokens).toEqual([])
  })
})

describe('저장 전 확인 · 권한', () => {
  it('Intune 이 화면 값을 쓰면 managedDevices 를 읽어 보고, 권한이 없으면 저장하고 "권한 일부 없음" 에 권한 이름', async () => {
    const r = await upsertSeatConnection(su, { provider: 'MICROSOFT', values: SHARED, reason: '첫 연결' }, graph({ deviceStatus: 403 }).f as never, NOW)
    expect(r.missing).toContain('DeviceManagementManagedDevices.Read.All')
    const [, ms] = await listSeatConnections(su, NOW)
    expect(ms.connection?.missing).toContain('DeviceManagementManagedDevices.Read.All')
  })

  it('Intune 이 .env 를 쓰거나 Intune 을 쓰지 않으면 managedDevices 를 읽지 않는다', async () => {
    Object.assign(process.env, ENV)
    const g = graph({ deviceStatus: 403 })
    expect((await upsertSeatConnection(su, { provider: 'MICROSOFT', values: SHARED, reason: '첫 연결' }, g.f as never, NOW)).missing).toEqual([])
    expect(vi.mocked(g.f).mock.calls.some(([q]) => q.url.includes('managedDevices'))).toBe(false)
  })

  it('다른 앱 등록 — 읽지 못하면 저장하지 않는다. Microsoft 연결 정보가 없거나 .env 를 쓰면 없는 것과 같다(404)', async () => {
    await expect(upsertIntuneConnection(su, { values: OTHER, reason: 'x' }, graph().f as never)).rejects.toBeInstanceOf(NotFound)
    await saveShared()
    await expect(upsertIntuneConnection(su, { values: OTHER, reason: 'x' }, graph({ deviceStatus: 403 }).f as never)).rejects.toBeInstanceOf(Invalid)
    expect(await intuneSetup()).toEqual({ env: false, separateHint: null })
    await expect(upsertIntuneConnection(su, { values: OTHER, reason: '' }, graph().f as never)).rejects.toBeInstanceOf(Invalid)
    Object.assign(process.env, ENV)
    await expect(upsertIntuneConnection(su, { values: OTHER, reason: 'x' }, graph().f as never)).rejects.toBeInstanceOf(NotFound)
    await expect(deleteIntuneConnection(su, { reason: 'x' })).rejects.toBeInstanceOf(NotFound)
    delete process.env.INTUNE_TENANT_ID; delete process.env.INTUNE_CLIENT_ID; delete process.env.INTUNE_CLIENT_SECRET
    process.env.ENDPOINT_PROVIDER = 'jamf'
    await expect(upsertIntuneConnection(su, { values: OTHER, reason: 'x' }, graph().f as never)).rejects.toBeInstanceOf(NotFound)
  })

  it('변경 이력 · 로그에 비밀값이 없다 — 끝 4자리만', async () => {
    await saveShared()
    await upsertIntuneConnection(su, { values: OTHER, reason: '다른 등록' }, graph().f as never)
    await deleteIntuneConnection(su, { reason: '같은 등록으로' })
    await deleteSeatConnection(su, { provider: 'MICROSOFT', reason: '정리' })
    const logs = await prisma.changeLog.findMany({ where: { entityId: { startsWith: 'seatSync.MICROSOFT' } }, orderBy: { at: 'asc' } })
    expect(logs.map((l) => [l.entityId, l.action])).toEqual([
      ['seatSync.MICROSOFT', 'CREATE'], ['seatSync.MICROSOFT.intune', 'CREATE'], ['seatSync.MICROSOFT.intune', 'DELETE'], ['seatSync.MICROSOFT', 'DELETE'],
    ])
    const everything = [...said, JSON.stringify(logs)].join('\n')
    for (const v of [SHARED_SECRET, OTHER_SECRET, OTHER.tenantId, SHARED.tenantId]) expect(everything).not.toContain(v)
    expect(JSON.stringify(logs)).toContain('····cd34')
    // 연결 정보를 지우면 다른 앱 등록도 함께 없다
    expect(await openWorkspaceConn('MICROSOFT')).toBeNull()
  })
})

describe('외부 연동 "Microsoft" 줄 — 등록되지 않은 앱 갈래', () => {
  it('실행 기록이 없으면 기록 없음 · 성공이면 연결됨 · 실패가 이어지면 첫 실패부터 센 날수', async () => {
    await saveShared()
    const ms = async () => (await listSeatConnections(su, NOW)).find((l) => l.provider === 'MICROSOFT')!.unlisted
    expect(await ms()).toMatchObject({ state: 'NO_HISTORY' })
    await prisma.unlistedAppRun.create({ data: { provider: 'MICROSOFT', at: new Date('2026-12-25T05:55:00+09:00'), ok: true } })
    expect(await ms()).toMatchObject({ state: 'CONNECTED', lastOkAt: new Date('2026-12-25T05:55:00+09:00').toISOString() })
    await prisma.unlistedAppRun.create({ data: { provider: 'MICROSOFT', at: new Date('2026-12-26T05:55:00+09:00'), ok: false, failReason: 'AUTH' } })
    await prisma.unlistedAppRun.create({ data: { provider: 'MICROSOFT', at: new Date('2026-12-27T05:55:00+09:00'), ok: false, failReason: 'AUTH' } })
    expect(await ms()).toMatchObject({ state: 'FAILING', failDays: 3 })
    expect(await listSeatConnections({ ...su, features: new Set<FeatureId>([...DEFAULT_ON, 'seat-sync']) }, NOW).then((l) => l[1].unlisted)).toBeNull()
  })
})
