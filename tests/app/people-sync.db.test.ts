// 임직원 자동 반영(03-flows 14-3 · 03-decisions 13-357 · 리뷰 R-300). DB 를 쓰는 테스트다.
// Google 로 나갈 수 없으므로 공식 문서의 응답 꼴(Directory `users.list`, Licensing `listForProduct`)을 흉내 낸다.
// 이메일 · 이름 · 키는 모두 지어낸 값이다(example.com).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { saveFeature, listFeatures } from '@/core/app/settings/features'
import { SeatHttpError, type SeatFetch } from '@/core/app/workspace/http'
import { upsertSeatConnection } from '@/modules/account/service'
import {
  confirmPeopleSync, deleteSyncExcluded, deleteSyncPerson, disposePerson, getPeopleSyncLine, getPeopleSyncPreview, getPersonDetail,
  countPeopleChecksToday, listPeople, runPeopleSync,
} from '@/modules/directory/service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const SYNC_ON = new Set<FeatureId>([...DEFAULT_ON, 'seat-sync', 'people-sync'])
const SEAT_ON = new Set<FeatureId>([...DEFAULT_ON, 'seat-sync'])
const SU = 'peoplesync-su'
const su = (features = SYNC_ON): Ctx => ({ ...asSuper(SU), features })
const admin: Ctx = { ...asCtx('u-admin', OLD_ADMIN), features: SYNC_ON }
const DAY1 = new Date('2026-12-25T05:45:00+09:00')
const DAY2 = new Date('2026-12-26T05:45:00+09:00')

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const KEY_JSON = JSON.stringify({
  type: 'service_account', client_email: 'sync@demo-project.iam.gserviceaccount.com',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }).toString(), private_key_id: 'keyid00ab12',
})
const GOOGLE_VALUES = { serviceAccountKey: KEY_JSON, adminEmail: 'directory-admin@example.com', customerId: 'C01abc234' }

type GUser = { primaryEmail: string; name: string; suspended?: boolean; dept?: string; title?: string; aliases?: string[]; licensed?: boolean }

/** Google 토큰 · Licensing · Directory users.list. 사용자 목록은 쪽 둘로 나눠 돌려준다 */
function google(users: () => GUser[], o: { fail?: number } = {}) {
  const asked: { url: string; method: string }[] = []
  const f: SeatFetch = vi.fn(async (req) => {
    asked.push({ url: req.url, method: req.method })
    if (req.url === 'https://oauth2.googleapis.com/token') return { access_token: 'google-token', expires_in: 3600 }
    if (o.fail) throw new SeatHttpError(o.fail)
    const u = new URL(req.url)
    if (u.hostname === 'licensing.googleapis.com') {
      return { items: users().filter((x) => x.licensed !== false).map((x) => ({ userId: x.primaryEmail, skuId: '1010020027', skuName: 'Business Standard' })) }
    }
    const list = users()
    const second = u.searchParams.get('pageToken') === 'p2'
    const page = second ? list.slice(2) : list.slice(0, 2)
    return {
      kind: 'admin#directory#users',
      users: page.map((x) => ({
        primaryEmail: x.primaryEmail, aliases: x.aliases, name: { fullName: x.name }, suspended: x.suspended ?? false, archived: false,
        organizations: x.dept ? [{ primary: true, department: x.dept, title: x.title }] : undefined,
      })),
      ...(!second && list.length > 2 ? { nextPageToken: 'p2' } : {}),
    }
  })
  return { f, asked }
}

const said: string[] = []
const alerts: string[] = []
const alert = async (t: string) => { alerts.push(t) }

let usersNow: GUser[] = []
const g = google(() => usersNow)

beforeEach(async () => {
  await cleanDb()
  said.length = 0
  alerts.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  await prisma.user.upsert({ where: { id: SU }, create: { id: SU, name: '임직원 연동 테스트 최고', email: `${SU}@example.com`, role: 'SUPERADMIN' }, update: {} })
  await prisma.appSetting.upsert({ where: { id: 1 }, create: { id: 1, featuresOn: [...SEAT_ON] }, update: { featuresOn: [...SEAT_ON], peopleSyncConfirmedAt: null } })
  await prisma.org.create({ data: { name: '영업팀' } })
  usersNow = [
    { primaryEmail: 'jiwoo.han@example.com', name: '한지우', dept: '영업팀', title: '선임' },
    { primaryEmail: 'serin.oh@example.com', name: '오세린', dept: '없는 팀' },
    { primaryEmail: 'room-a@example.com', name: '회의실 A', licensed: false },
  ]
  await upsertSeatConnection(su(SEAT_ON), { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: '첫 연결' }, g.f, DAY1)
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: SU } })
})
afterEach(() => {
  vi.restoreAllMocks()
  delete process.env.DATA_ENCRYPTION_KEY
})

describe('처음 켤 때 확인(13-357 ③)', () => {
  it('확인 전에는 매일 작업이 아무것도 하지 않고, 기능 탭에서 바로 켤 수 없다', async () => {
    expect(await runPeopleSync(g.f, alert, DAY1)).toBeNull()
    expect(await prisma.person.count()).toBe(0)
    await expect(saveFeature(su(SEAT_ON), { id: 'people-sync', on: true, reason: '켬' })).rejects.toBeInstanceOf(Invalid)
    const row = (await listFeatures(su(SEAT_ON))).groups.flatMap((x) => x.rows).find((r) => r.id === 'people-sync')!
    expect(row.firstConfirm).toBe(true)
  })

  it('미리보기 — 저장하지 않고 등록 예정 · 조직 없음 · 이름(이메일 없음). 최고 관리자가 아니면 404', async () => {
    await expect(getPeopleSyncPreview(admin, g.f, DAY1)).rejects.toBeInstanceOf(NotFound)
    const p = await getPeopleSyncPreview(su(SEAT_ON), g.f, DAY1)
    expect(p).toEqual({ state: 'OK', create: 2, noOrg: 1, names: [{ name: '오세린', orgName: null }, { name: '한지우', orgName: '영업팀' }], more: 0 })
    expect(JSON.stringify(p)).not.toContain('@')
    expect(await prisma.person.count()).toBe(0)
  })

  it('읽지 못하면 미리보기는 실패 한 줄이고 [등록]은 400 — 켜지 않는다', async () => {
    const bad = google(() => usersNow, { fail: 403 })
    expect(await getPeopleSyncPreview(su(SEAT_ON), bad.f, DAY1)).toEqual({ state: 'FAILED' })
    await expect(confirmPeopleSync(su(SEAT_ON), { reason: '켬' }, bad.f, DAY1)).rejects.toBeInstanceOf(Invalid)
    expect((await prisma.appSetting.findUnique({ where: { id: 1 } }))!.featuresOn).not.toContain('people-sync')
  })

  it('[등록] — 기능을 켜고 같은 트랜잭션에서 등록 · 사람마다 PERSON_CREATE(자동 수집, via sync) · 실행 기록', async () => {
    expect(await confirmPeopleSync(su(SEAT_ON), { reason: '입사자 자동 등록' }, g.f, DAY1)).toEqual({ created: 2 })
    const s = (await prisma.appSetting.findUnique({ where: { id: 1 } }))!
    expect(s.featuresOn).toContain('people-sync')
    expect(s.peopleSyncConfirmedAt).not.toBeNull()
    const people = await prisma.person.findMany({ orderBy: { email: 'asc' }, include: { org: true } })
    expect(people.map((p) => [p.email, p.name, p.status, p.employment, p.title, p.org?.name ?? null, p.jobRoleId, p.syncCreatedAt !== null])).toEqual([
      ['jiwoo.han@example.com', '한지우', 'ACTIVE', 'EMPLOYEE', '선임', '영업팀', null, true],
      ['serin.oh@example.com', '오세린', 'ACTIVE', 'EMPLOYEE', null, null, null, true],
    ])
    const logs = await prisma.changeLog.findMany({ where: { type: 'PERSON_CREATE' } })
    expect(logs).toHaveLength(2)
    expect(logs.every((l) => l.source === 'collect' && l.actorId === null && (l.after as { via?: string }).via === 'sync')).toBe(true)
    const run = await prisma.peopleSyncRun.findFirstOrThrow()
    expect(run).toMatchObject({ provider: 'GOOGLE', ok: true, users: 3, created: 2, flagged: 0, failReason: null })
    // 껐다 다시 켜면 다시 묻지 않는다
    await saveFeature(su(), { id: 'people-sync', on: false, reason: '끔' })
    await saveFeature(su(SEAT_ON), { id: 'people-sync', on: true, reason: '다시 켬' })
    // 조회만 불렀다
    expect(g.asked.every((a) => a.method === 'GET' || a.url === 'https://oauth2.googleapis.com/token')).toBe(true)
  })
})

describe('매일 작업 — 확인 필요(13-357 ②)', () => {
  beforeEach(async () => {
    await confirmPeopleSync(su(SEAT_ON), { reason: '켬' }, g.f, DAY1)
  })

  it('이미 있는 사람은 덮지 않고, 정지 · 사라짐 · 퇴사자 활성은 확인 필요 — 휴직자 정지는 표시하지 않음', async () => {
    const jiwoo = await prisma.person.findUniqueOrThrow({ where: { email: 'jiwoo.han@example.com' } })
    await prisma.person.update({ where: { id: jiwoo.id }, data: { name: '한지우(직접 고침)' } })
    const left = await prisma.person.create({ data: { name: '문서준', email: 'seojun.moon@example.com', status: 'LEFT' } })
    const leave = await prisma.person.create({ data: { name: '강하린', email: 'harin.kang@example.com', status: 'ON_LEAVE' } })
    usersNow = [
      { primaryEmail: 'jiwoo.han@example.com', name: '한지우', suspended: true },
      // 오세린은 목록에서 사라짐(어제 보였음)
      { primaryEmail: 'seojun.moon@example.com', name: '문서준' },
      { primaryEmail: 'harin.kang@example.com', name: '강하린', suspended: true },
    ]
    const r = await runPeopleSync(g.f, alert, DAY2)
    expect(r?.GOOGLE).toMatchObject({ ok: true, created: 0, flagged: 3 })
    expect((await prisma.person.findUniqueOrThrow({ where: { id: jiwoo.id } })).name).toBe('한지우(직접 고침)')
    const checks = await listPeople(su(), { check: true })
    const by = Object.fromEntries(checks.map((p) => [p.name, p.syncCheck]))
    expect(by).toEqual({ '한지우(직접 고침)': 'SUSPENDED', '오세린': 'SUSPENDED', '문서준': 'LEFT_ACTIVE' })
    // 대시보드 오늘 할 일 "임직원 변경 확인"(13-376 ④ · 리뷰 R-308) — 목록 "확인 필요" 와 같은 수, 사유는 정한 차례
    expect(await countPeopleChecksToday(su())).toEqual({ count: 3, reasons: ['SUSPENDED', 'LEFT_ACTIVE'] })
    expect(await countPeopleChecksToday({ ...su(), features: SEAT_ON })).toBeNull()
    expect(checks.find((p) => p.id === leave.id)).toBeUndefined()
    expect(left.status).toBe('LEFT')
    // 기능이 꺼져 있으면 값을 무시하고 이유도 싣지 않는다
    const off = await listPeople({ ...su(), features: SEAT_ON }, { check: true })
    expect(off.length).toBe(await prisma.person.count())
    expect(off.every((p) => p.syncCheck === undefined && p.syncCreatedDay === undefined)).toBe(true)
  })

  it('조직 없음은 계산 — 조직을 넣으면 빠진다. 상세에 "자동"(처음 등록한 날)', async () => {
    const serin = await prisma.person.findUniqueOrThrow({ where: { email: 'serin.oh@example.com' } })
    expect((await listPeople(su(), { check: true })).map((p) => [p.name, p.syncCheck])).toEqual([['오세린', 'NO_ORG']])
    expect(await countPeopleChecksToday(su())).toEqual({ count: 1, reasons: ['NO_ORG'] })
    expect((await getPersonDetail(su(), serin.id)).syncCreatedDay).toBe('2026-12-25')
    expect((await getPersonDetail({ ...su(), features: SEAT_ON }, serin.id)).syncCreatedDay).toBeUndefined()
    const org = await prisma.org.findFirstOrThrow()
    await prisma.person.update({ where: { id: serin.id }, data: { orgId: org.id } })
    expect(await listPeople(su(), { check: true })).toEqual([])
  })

  it('목록을 받지 못한 날은 그 공급자 몫을 그대로 두고 이유 코드만 — 경보 · 로그에 이메일이 없다', async () => {
    usersNow = [{ primaryEmail: 'jiwoo.han@example.com', name: '한지우', suspended: true }]
    await runPeopleSync(g.f, alert, DAY2)
    const before = await prisma.peopleSyncCheck.count()
    expect(before).toBe(2)
    const bad = google(() => [], { fail: 500 })
    const r = await runPeopleSync(bad.f, alert, new Date('2026-12-27T05:45:00+09:00'))
    expect(r?.GOOGLE).toEqual({ ok: false, failReason: 'HTTP' })
    expect(await prisma.peopleSyncCheck.count()).toBe(before)
    expect(await prisma.person.count()).toBe(2)
    const runs = await prisma.peopleSyncRun.findMany({ where: { ok: false } })
    expect(runs.map((x) => x.failReason)).toEqual(['HTTP'])
    expect(alerts).toEqual(['[K-ITAM] 임직원 자동 반영 실패 — Google Workspace · HTTP · 2026-12-27'])
    expect(JSON.stringify(runs) + said.join('\n') + alerts.join('\n')).not.toMatch(/@example\.com/)
    expect(await getPeopleSyncLine(su(), new Date('2026-12-27T09:00:00+09:00'))).toMatchObject({ state: 'FAILING', days: 0, warn: false })
  })
})

describe('[대상 아님] · [복원]', () => {
  beforeEach(async () => {
    await confirmPeopleSync(su(SEAT_ON), { reason: '켬' }, g.f, DAY1)
  })

  it('지우고 기억한다 — 다음 수집이 다시 등록하지 않고, 복원하면 다시 등록한다', async () => {
    const serin = await prisma.person.findUniqueOrThrow({ where: { email: 'serin.oh@example.com' } })
    expect(await deleteSyncPerson(su(), { id: serin.id }, DAY1)).toBe('DELETED')
    expect(await prisma.person.findUnique({ where: { id: serin.id } })).toBeNull()
    const del = await prisma.changeLog.findFirstOrThrow({ where: { type: 'PERSON_DELETE' } })
    expect(del).toMatchObject({ entity: 'person', entityId: serin.id, action: 'DELETE', actorId: SU })
    expect((del.after as { reason: string }).reason).toBe('대상 아님')
    await runPeopleSync(g.f, alert, DAY2)
    expect(await prisma.person.findUnique({ where: { email: 'serin.oh@example.com' } })).toBeNull()
    const line = await getPeopleSyncLine(su(), DAY2)
    expect(line?.excluded.map((x) => [x.kind, x.name, x.masked.includes('@') ? 'masked' : x.masked])).toEqual([['DELETED', '오세린', 'masked']])
    await deleteSyncExcluded(su(), { email: 'serin.oh@example.com' })
    await runPeopleSync(g.f, alert, new Date('2026-12-27T05:45:00+09:00'))
    expect(await prisma.person.findUnique({ where: { email: 'serin.oh@example.com' } })).not.toBeNull()
  })

  it('자동 등록이어도 기록(서약)이 있으면 지우지 않고 그 확인 줄만 숨긴다 — 다음 수집도 다시 띄우지 않고, 복원하면 다시 보인다', async () => {
    const serin = await prisma.person.findUniqueOrThrow({ where: { email: 'serin.oh@example.com' } })
    expect((await getPersonDetail(su(), serin.id)).syncCheck).toBe('NO_ORG')
    await prisma.securityPledge.create({ data: { personId: serin.id, signedOn: new Date('2026-12-01'), source: 'MANUAL', createdBy: SU } })
    expect(await deleteSyncPerson(su(), { id: serin.id }, DAY1)).toBe('HIDDEN')
    expect(await prisma.person.findUnique({ where: { id: serin.id } })).not.toBeNull()
    expect(await prisma.peopleSyncExcluded.count()).toBe(0)
    expect(await listPeople(su(), { check: true })).toEqual([])
    expect((await getPersonDetail(su(), serin.id)).syncCheck).toBeUndefined()
    const log1 = await prisma.changeLog.findFirstOrThrow({ where: { type: 'SETTING_UPDATE', label: '임직원 자동 반영 대상 아님' } })
    expect(log1.after).toEqual({ excluded: '오세린 · 조직 없음' })
    await runPeopleSync(g.f, alert, DAY2)
    expect(await listPeople(su(), { check: true })).toEqual([])
    const line = await getPeopleSyncLine(su(), DAY2)
    expect(line?.excluded).toMatchObject([{ kind: 'HIDDEN', personId: serin.id, reason: 'NO_ORG', name: '오세린' }])
    await deleteSyncExcluded(su(), { personId: serin.id, reason: 'NO_ORG' })
    expect((await listPeople(su(), { check: true })).map((p) => [p.name, p.syncCheck])).toEqual([['오세린', 'NO_ORG']])
    expect(await prisma.person.findUnique({ where: { id: serin.id } })).not.toBeNull()
  })

  it('계정이 있으면(다른 모듈의 표) 지우기만 되돌리고 숨긴다 — 같은 트랜잭션, 사람 · 계정 그대로', async () => {
    const serin = await prisma.person.findUniqueOrThrow({ where: { email: 'serin.oh@example.com' } })
    const sw = await prisma.software.create({ data: { name: '테스트 협업 도구', type: 'SAAS' } })
    await prisma.softwareAccount.create({ data: { softwareId: sw.id, personId: serin.id, consumesSeat: false } })
    expect(await deleteSyncPerson(su(), { id: serin.id }, DAY1)).toBe('HIDDEN')
    expect(await prisma.person.findUnique({ where: { id: serin.id } })).not.toBeNull()
    expect(await prisma.softwareAccount.count({ where: { personId: serin.id } })).toBe(1)
    expect(await prisma.peopleSyncExcluded.count()).toBe(0)
    expect(await prisma.peopleSyncHidden.count({ where: { personId: serin.id, reason: 'NO_ORG' } })).toBe(1)
    expect(await prisma.changeLog.count({ where: { type: 'PERSON_DELETE' } })).toBe(0)
  })

  it('직접 등록한 퇴사자의 "퇴사자 계정 활성" 줄 — 사람 기록이 남고 같은 이유로 다시 띄우지 않는다. 복원하면 다음 수집에 다시', async () => {
    const left = await prisma.person.create({ data: { name: '문서준', email: 'seojun.moon@example.com', status: 'LEFT', title: '책임' } })
    usersNow = [...usersNow, { primaryEmail: 'seojun.moon@example.com', name: '문서준' }]
    await runPeopleSync(g.f, alert, DAY2)
    expect((await listPeople(su(), { check: true })).find((p) => p.id === left.id)?.syncCheck).toBe('LEFT_ACTIVE')
    expect(await deleteSyncPerson(su(), { id: left.id }, DAY2)).toBe('HIDDEN')
    expect(await prisma.person.findUniqueOrThrow({ where: { id: left.id } })).toMatchObject({ name: '문서준', status: 'LEFT', title: '책임' })
    const day3 = new Date('2026-12-27T05:45:00+09:00')
    await runPeopleSync(g.f, alert, day3)
    expect((await listPeople(su(), { check: true })).find((p) => p.id === left.id)).toBeUndefined()
    expect(await prisma.peopleSyncCheck.count({ where: { personId: left.id } })).toBe(0)
    await deleteSyncExcluded(su(), { personId: left.id, reason: 'LEFT_ACTIVE' })
    await runPeopleSync(g.f, alert, new Date('2026-12-28T05:45:00+09:00'))
    expect((await listPeople(su(), { check: true })).find((p) => p.id === left.id)?.syncCheck).toBe('LEFT_ACTIVE')
  })

  it('확인 필요 줄이 없으면 400, 기능이 꺼져 있으면 404', async () => {
    const jiwoo = await prisma.person.findUniqueOrThrow({ where: { email: 'jiwoo.han@example.com' } })
    await expect(deleteSyncPerson(su(), { id: jiwoo.id })).rejects.toThrow('확인 필요 줄이 없습니다.')
    await expect(deleteSyncPerson(su(), { id: jiwoo.id })).rejects.toBeInstanceOf(Invalid)
    await expect(deleteSyncPerson({ ...su(), features: SEAT_ON }, { id: jiwoo.id })).rejects.toBeInstanceOf(NotFound)
    expect(await prisma.person.findUnique({ where: { id: jiwoo.id } })).not.toBeNull()
  })

  it('파기하면 그 사람의 보인 시각 · 확인 필요 줄 · 숨긴 줄을 같은 트랜잭션에서 지운다', async () => {
    const jiwoo = await prisma.person.findUniqueOrThrow({ where: { email: 'jiwoo.han@example.com' } })
    usersNow = [{ primaryEmail: 'jiwoo.han@example.com', name: '한지우' }]
    await prisma.person.update({ where: { id: jiwoo.id }, data: { status: 'LEFT', retainUntil: new Date('2026-12-01') } })
    await runPeopleSync(g.f, alert, DAY2)
    expect(await prisma.peopleSyncCheck.count({ where: { personId: jiwoo.id } })).toBe(1)
    await prisma.peopleSyncHidden.create({ data: { personId: jiwoo.id, reason: 'SUSPENDED', hiddenAt: DAY2 } })
    const v = (await prisma.person.findUniqueOrThrow({ where: { id: jiwoo.id } })).version
    await disposePerson(su(), { id: jiwoo.id, version: v }, DAY2)
    expect(await prisma.peopleSyncSeen.count({ where: { email: 'jiwoo.han@example.com' } })).toBe(0)
    expect(await prisma.peopleSyncCheck.count({ where: { personId: jiwoo.id } })).toBe(0)
    expect(await prisma.peopleSyncHidden.count({ where: { personId: jiwoo.id } })).toBe(0)
  })
})
