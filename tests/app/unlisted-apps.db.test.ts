// 원장에 없는 업무 도구(03-flows 47 · 03-decisions 13-359 · 리뷰 R-301). DB 를 쓰는 테스트다.
// Microsoft 로 나갈 수 없으므로 Graph 공식 문서의 응답 꼴(`oauth2PermissionGrants` 목록 · `servicePrincipal` 한 건)을 흉내 낸다.
// 앱 이름 · 테넌트 · 키는 모두 지어낸 값이다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { randomBytes } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Conflict, Forbidden, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { SeatHttpError, type SeatFetch } from '@/modules/account/seat-sync'
import {
  countUnlistedAppsNote, countUnlistedToday, createSoftware, linkUnlistedApp, listUnlistedApps, runUnlistedApps, runUnlistedAppsCleanup, updateUnlistedApp,
  upsertSeatConnection,
} from '@/modules/account/service'
import { softwareReviewCounts } from '@/modules/account/hooks'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'seat-sync', 'unlisted-apps'])
const SEAT_ONLY = new Set<FeatureId>([...DEFAULT_ON, 'seat-sync'])
const SU = 'unlisted-su'
const su: Ctx = { ...asSuper(SU), features: ON }
const admin: Ctx = { ...asCtx('u-admin', OLD_ADMIN), features: ON }
const viewer: Ctx = { ...asCtx('u-viewer', { software: 1 }), features: ON }
const DAY1 = new Date('2026-12-25T05:55:00+09:00')
const DAY2 = new Date('2026-12-26T05:55:00+09:00')
const TENANT = '11111111-2222-3333-4444-555555555555'
const MS_VALUES = { tenantId: TENANT, clientId: '66666666-7777-8888-9999-00000000cd34', clientSecret: 'ms-secret-not-real-value' }
const SP_SKETCH = 'a0000000-0000-4000-8000-000000000001'
const SP_TALK = 'a0000000-0000-4000-8000-000000000002'
const SP_DOCU = 'a0000000-0000-4000-8000-000000000003'
const SP_OWN = 'a0000000-0000-4000-8000-000000000004'
const SP_GRAPH = 'a0000000-0000-4000-8000-000000000005'
const SP_GONE = 'a0000000-0000-4000-8000-000000000006'
const SP_NEW = 'a0000000-0000-4000-8000-000000000007'
const MS_TENANT = 'f8cdef31-a31e-4b4a-93e4-5f571e91255a'

type App = { id: string; name: string; owner: string | null; users: string[]; all?: boolean }
const SKETCH: App = { id: SP_SKETCH, name: 'Sketchline', owner: '99999999-0000-0000-0000-00000000aaaa', users: ['u1', 'u2', 'u1'] }
const TALK: App = { id: SP_TALK, name: 'Talkbase™', owner: '99999999-0000-0000-0000-00000000bbbb', users: [], all: true }
const DOCU: App = { id: SP_DOCU, name: 'Docuworks Cloud', owner: '99999999-0000-0000-0000-00000000cccc', users: ['u3'] }
const OWN: App = { id: SP_OWN, name: '사내 결재 앱', owner: TENANT, users: ['u1'] }
const MSFT: App = { id: SP_GRAPH, name: 'Microsoft Graph Explorer', owner: MS_TENANT, users: ['u2'] }
const GONE: App = { id: SP_GONE, name: '지운 앱', owner: null, users: ['u4'] }

/** Microsoft 토큰 · subscribedSkus(연결 저장 때 확인) · oauth2PermissionGrants(쪽 둘) · servicePrincipals/{id} */
function graph(apps: () => App[], o: { failOn?: string } = {}) {
  const asked: { url: string; method: string }[] = []
  const f: SeatFetch = vi.fn(async (req) => {
    asked.push({ url: req.url, method: req.method })
    if (req.method === 'POST') return { token_type: 'Bearer', access_token: 'ms-token' }
    const u = new URL(req.url)
    if (u.pathname.endsWith('/subscribedSkus')) return { value: [] }
    if (u.pathname.endsWith('/users')) return { value: [] }
    if (u.pathname.endsWith('/oauth2PermissionGrants')) {
      const grants = apps().flatMap((a) => [
        ...a.users.map((p, i) => ({ id: `${a.id}-g${i}`, clientId: a.id, consentType: 'Principal', principalId: p, resourceId: 'res-graph', scope: 'User.Read' })),
        ...(a.all ? [{ id: `${a.id}-all`, clientId: a.id, consentType: 'AllPrincipals', principalId: null, resourceId: 'res-graph', scope: 'User.Read' }] : []),
      ])
      const second = u.searchParams.get('$skiptoken') === 'p2'
      const half = Math.ceil(grants.length / 2)
      return {
        value: second ? grants.slice(half) : grants.slice(0, half),
        ...(!second ? { '@odata.nextLink': 'https://graph.microsoft.com/v1.0/oauth2PermissionGrants?$skiptoken=p2' } : {}),
      }
    }
    const id = decodeURIComponent(u.pathname.split('/').pop() ?? '')
    if (o.failOn === id) throw new SeatHttpError(503)
    const a = apps().find((x) => x.id === id)
    if (!a || a === GONE) throw new SeatHttpError(404)
    return { id: a.id, appId: `app-${a.id}`, displayName: a.name, appOwnerOrganizationId: a.owner }
  })
  return { f, asked }
}

const said: string[] = []
let appsNow: App[] = []
const g = graph(() => appsNow)
const setFeatures = (on: Set<FeatureId>) => prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...on] }, update: { featuresOn: [...on] } })

beforeEach(async () => {
  await cleanDb()
  said.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  await prisma.user.upsert({ where: { id: SU }, create: { id: SU, name: '앱 찾기 테스트 최고', email: `${SU}@example.com`, role: 'SUPERADMIN' }, update: {} })
  await setFeatures(ON)
  await prisma.software.create({ data: { name: 'Docuworks-Cloud', type: 'SAAS' } })
  await prisma.software.create({ data: { name: 'Sketchline Pro', type: 'SAAS' } })
  appsNow = [SKETCH, TALK, DOCU, OWN, MSFT, GONE]
  await upsertSeatConnection(su, { provider: 'MICROSOFT', values: MS_VALUES, reason: '첫 연결' }, g.f, DAY1)
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: SU } })
})
afterEach(() => {
  vi.restoreAllMocks()
  delete process.env.DATA_ENCRYPTION_KEY
})

const rowsOf = () => prisma.unlistedApp.findMany({ orderBy: { appKey: 'asc' } })

describe('하루 수집(13-359 ②③)', () => {
  it('연결 정보가 없으면 아무것도 하지 않는다', async () => {
    await prisma.seatSyncConnection.deleteMany()
    expect(await runUnlistedApps(g.f, DAY1)).toBeNull()
    expect(await prisma.unlistedAppRun.count()).toBe(0)
  })

  it('끝까지 받으면 자기 회사 앱 · Microsoft 앱 · 지운 앱을 빼고 남기고, 이름이 정확히 같은 원장 소프트웨어에 자동으로 잇는다', async () => {
    expect(await runUnlistedApps(g.f, DAY1)).toEqual({ ok: true, apps: 3, linked: 1 })
    const rows = await rowsOf()
    expect(rows.map((r) => [r.appKey, r.name, r.userCount, r.allUsers])).toEqual([
      [SP_SKETCH, 'Sketchline', 2, false],
      [SP_TALK, 'Talkbase™', 0, true],
      [SP_DOCU, 'Docuworks Cloud', 1, false],
    ])
    const docu = await prisma.software.findFirstOrThrow({ where: { name: 'Docuworks-Cloud' } })
    expect(rows.find((r) => r.appKey === SP_DOCU)?.softwareId).toBe(docu.id)
    // 자동 연결은 변경 이력을 남기지 않는다(판단 — 사람이 한 일이 아님)
    expect(await prisma.changeLog.count({ where: { type: 'UNLISTED_APP_LINK' } })).toBe(0)
    // 공급자 쪽에는 읽기만 — POST 는 토큰 한 번뿐
    expect(g.asked.filter((a) => a.method !== 'GET' && !a.url.includes('login.microsoftonline.com'))).toEqual([])
    expect(await prisma.unlistedAppRun.findFirstOrThrow({ orderBy: { at: 'desc' } })).toMatchObject({ ok: true, apps: 3, linked: 1, failReason: null })
  })

  it('중간에 실패한 날은 아무것도 바꾸지 않고 실행 기록에 이유만 남긴다', async () => {
    await runUnlistedApps(g.f, DAY1)
    const before = await rowsOf()
    appsNow = [SKETCH, TALK, DOCU, { ...DOCU, id: SP_NEW, name: '새 앱' }]
    const bad = graph(() => appsNow, { failOn: SP_NEW })
    expect(await runUnlistedApps(bad.f, DAY2)).toEqual({ ok: false, failReason: expect.any(String) })
    expect(await rowsOf()).toEqual(before)
    const run = await prisma.unlistedAppRun.findFirstOrThrow({ where: { ok: false } })
    expect(run.failReason).not.toBeNull()
    expect(said.join('\n')).not.toContain('ms-secret-not-real-value')
  })

  it('다음 날 보이지 않은 앱은 사용자 0 이 되어 목록에서 내려가고, 첫 보인 날은 그대로', async () => {
    await runUnlistedApps(g.f, DAY1)
    appsNow = [TALK]
    await runUnlistedApps(g.f, DAY2)
    const sketch = await prisma.unlistedApp.findFirstOrThrow({ where: { appKey: SP_SKETCH } })
    expect([sketch.userCount, sketch.firstSeenAt.toISOString()]).toEqual([0, DAY1.toISOString()])
    expect((await listUnlistedApps(admin))?.rows.map((r) => r.appKey)).toEqual([SP_TALK])
    // 대시보드 오늘 할 일 "등록되지 않은 앱"(13-376 ④ · 리뷰 R-308) — 판정 안 한 줄만, 부가 설명은 공급자
    expect(await countUnlistedToday(admin)).toEqual({ count: 1, providers: ['Microsoft 365'] })
  })

  it('실행 기록은 1년 뒤 지운다', async () => {
    await runUnlistedApps(g.f, DAY1)
    expect(await runUnlistedAppsCleanup(new Date(DAY1.getTime() + 364 * 86_400_000))).toBe(0)
    expect(await runUnlistedAppsCleanup(new Date(DAY1.getTime() + 366 * 86_400_000))).toBe(1)
  })
})

describe('구획 · 판정(13-359 ④⑤)', () => {
  beforeEach(async () => { await runUnlistedApps(g.f, DAY1) })

  it('구획 — 판정 안 한 줄만, 전체 동의는 "전체"(null), 비슷한 이름 후보는 자동으로 잇지 않고 맨 위 후보로만', async () => {
    const d = await listUnlistedApps(admin)
    expect(d?.rows.map((r) => [r.appKey, r.users]).sort()).toEqual([[SP_SKETCH, 2], [SP_TALK, null]])
    expect(d?.rows.find((r) => r.appKey === SP_SKETCH)?.similar.map((s) => s.name)).toEqual(['Sketchline Pro'])
    expect(d?.canEdit).toBe(true)
    const v = await listUnlistedApps(viewer)
    expect([v?.canEdit, v?.software, v?.rows[0]?.similar]).toEqual([false, [], []])
  })

  it('기능이 꺼지면 구획 없음 · 판정 404, 보기 권한만이면 403', async () => {
    const off: Ctx = { ...admin, features: SEAT_ONLY }
    expect(await listUnlistedApps(off)).toBeNull()
    expect(await countUnlistedAppsNote(off)).toBeNull()
    await expect(updateUnlistedApp(off, { provider: 'MICROSOFT', appKey: SP_SKETCH, excluded: true })).rejects.toBeInstanceOf(NotFound)
    await expect(updateUnlistedApp(viewer, { provider: 'MICROSOFT', appKey: SP_SKETCH, excluded: true })).rejects.toBeInstanceOf(Forbidden)
    await expect(linkUnlistedApp(viewer, { provider: 'MICROSOFT', appKey: SP_SKETCH, softwareId: 'x' })).rejects.toBeInstanceOf(Forbidden)
  })

  it('[대상 아님]은 다음 수집에도 기억되고, [복원]하면 돌아온다 — 둘 다 변경 이력', async () => {
    await updateUnlistedApp(admin, { provider: 'MICROSOFT', appKey: SP_TALK, excluded: true }, DAY1)
    await runUnlistedApps(g.f, DAY2)
    let d = await listUnlistedApps(admin)
    expect([d?.rows.map((r) => r.appKey), d?.excluded.map((r) => r.appKey)]).toEqual([[SP_SKETCH], [SP_TALK]])
    await expect(updateUnlistedApp(admin, { provider: 'MICROSOFT', appKey: SP_TALK, excluded: true })).rejects.toBeInstanceOf(Conflict)
    await updateUnlistedApp(admin, { provider: 'MICROSOFT', appKey: SP_TALK, excluded: false }, DAY2)
    d = await listUnlistedApps(admin)
    expect(d?.excluded).toEqual([])
    const logs = await prisma.changeLog.findMany({ where: { entity: 'unlisted_app' }, orderBy: { at: 'asc' } })
    expect(logs.map((l) => [l.type, l.entityId, l.label])).toEqual([
      ['UNLISTED_APP_EXCLUDE', `MICROSOFT:${SP_TALK}`, 'Talkbase™'],
      ['UNLISTED_APP_RESTORE', `MICROSOFT:${SP_TALK}`, 'Talkbase™'],
    ])
  })

  it('판정 안 한 줄을 모두 대상 아님으로 두어도 대상 아님 줄은 돌려준다 — 화면 머리 ⋯ 메뉴로 [복원] 에 닿게(13-359 ⑦)', async () => {
    for (const appKey of [SP_SKETCH, SP_TALK]) await updateUnlistedApp(admin, { provider: 'MICROSOFT', appKey, excluded: true })
    const d = await listUnlistedApps(admin)
    expect([d?.rows, d?.excluded.map((r) => r.appKey).sort()]).toEqual([[], [SP_SKETCH, SP_TALK]])
    expect(await countUnlistedAppsNote(admin)).toBeNull()
  })

  it('기존 소프트웨어에 잇기 · 새로 등록하며 잇기 — 목록에서 사라지고 소프트웨어 변경 이력', async () => {
    const pro = await prisma.software.findFirstOrThrow({ where: { name: 'Sketchline Pro' } })
    await linkUnlistedApp(admin, { provider: 'MICROSOFT', appKey: SP_SKETCH, softwareId: pro.id }, DAY1)
    await expect(linkUnlistedApp(admin, { provider: 'MICROSOFT', appKey: SP_SKETCH, softwareId: pro.id })).rejects.toBeInstanceOf(Conflict)
    const created = await createSoftware(admin, { name: 'Talkbase', type: 'SAAS', unlistedApp: { provider: 'MICROSOFT', appKey: SP_TALK } } as never)
    expect(await listUnlistedApps(admin)).toBeNull()
    expect(await countUnlistedAppsNote(admin)).toBeNull()
    expect((await prisma.unlistedApp.findFirstOrThrow({ where: { appKey: SP_TALK } })).softwareId).toBe(created.id)
    const logs = await prisma.changeLog.findMany({ where: { type: 'UNLISTED_APP_LINK' }, orderBy: { at: 'asc' } })
    expect(logs.map((l) => [l.entityId, l.after])).toEqual([[pro.id, { unlistedApp: 'Sketchline' }], [created.id, { unlistedApp: 'Talkbase™' }]])
  })
})

describe('연 1회 소프트웨어 재검토 줄(13-359 ⑥)', () => {
  it('덧붙임 "등록되지 않은 앱 n" 과 완료 때 남기는 두 칸 — 기능이 꺼지면 둘 다 없음', async () => {
    await runUnlistedApps(g.f, DAY1)
    expect(await countUnlistedAppsNote(admin)).toEqual({ unlistedApps: 2 })
    await updateUnlistedApp(admin, { provider: 'MICROSOFT', appKey: SP_TALK, excluded: true })
    const counts = await prisma.$transaction((tx) => softwareReviewCounts(tx, '2026'))
    expect(counts).toMatchObject({ apps: 2, undecided: 1 })
    await setFeatures(SEAT_ONLY)
    const off = await prisma.$transaction((tx) => softwareReviewCounts(tx, '2026'))
    expect(off).not.toHaveProperty('apps')
  })
})
