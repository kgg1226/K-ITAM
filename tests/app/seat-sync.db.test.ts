// 업무 도구 시트 할당 자동 반영(03-flows 41 · 03-decisions 13-349 · 리뷰 R-293). DB 를 쓰는 테스트다.
// Google · Microsoft 로 나갈 수 없으므로 공식 문서의 응답 꼴(Licensing `LicenseAssignmentList`, Graph `subscribedSkus` · `users`)을 흉내 낸다.
// 이메일 · 이름 · 키는 모두 지어낸 값이다(example.com).
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { generateKeyPairSync, randomBytes } from 'node:crypto'
import { prisma } from '@/core/infra/db'
import { log } from '@/core/infra/log'
import { DEFAULT_ON, type FeatureId } from '@/core/domain/features'
import { Invalid, NotFound } from '@/core/domain/errors'
import type { Ctx } from '@/core/domain/auth/ctx'
import { SeatHttpError, type SeatFetch } from '@/modules/account/seat-sync'
import {
  assignSeatEmail, countReclaimPending, countReclaimToday, countSeatChecks, countSeatChecksToday, deleteSeatConnection, listAccounts, listSeatChecks, listSeatConnections,
  createPlan, createSoftware, findSoftwareSeatAuto, listSeatSkuChoices, runSeatSync, updateAccount, updatePlanSeatSku, upsertSeatConnection,
} from '@/modules/account/service'
import { OLD_ADMIN, asCtx, asSuper } from '@/tests/ctx'
import { cleanDb } from '../db/clean'

const ON = new Set<FeatureId>([...DEFAULT_ON, 'seat-sync'])
const on = (c: Ctx): Ctx => ({ ...c, features: ON })
const SU = 'seatsync-su'
const su = on(asSuper(SU))
const admin = on(asCtx('u-admin', OLD_ADMIN))
const NOW = new Date('2026-12-23T05:50:00+09:00')

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 })
const PEM = privateKey.export({ type: 'pkcs8', format: 'pem' }).toString()
const KEY_JSON = JSON.stringify({ type: 'service_account', client_email: 'sync@demo-project.iam.gserviceaccount.com', private_key: PEM, private_key_id: 'keyid00ab12' })
const GOOGLE_VALUES = { serviceAccountKey: KEY_JSON, adminEmail: 'license-admin@example.com', customerId: 'C01abc234' }
const MS_SECRET = 'ms-secret-not-real-value'
const MS_VALUES = { tenantId: '11111111-2222-3333-4444-555555555555', clientId: '66666666-7777-8888-9999-00000000cd34', clientSecret: MS_SECRET }
const SKU_ID = '1010020027'
const SKU_KEY = `Google-Apps/${SKU_ID}`
const MS_SKU = 'c7df2760-2c81-4ef7-b578-5b5392b571df'

/** Google 토큰 · Licensing listForProduct 를 흉내 낸다. `emails` 가 그날 할당된 사람들 */
function google(emails: () => string[], o: { fail?: number } = {}) {
  const asked: { url: string; method: string }[] = []
  const f: SeatFetch = vi.fn(async (req) => {
    asked.push({ url: req.url, method: req.method })
    if (req.url === 'https://oauth2.googleapis.com/token') return { access_token: 'google-token', expires_in: 3600 }
    if (o.fail) throw new SeatHttpError(o.fail)
    const u = new URL(req.url)
    const list = emails()
    const page = u.searchParams.get('pageToken') === 'p2' ? list.slice(2) : list.slice(0, 2)
    return {
      kind: 'licensing#licenseAssignmentList',
      items: page.map((userId) => ({ kind: 'licensing#licenseAssignment', userId, productId: 'Google-Apps', skuId: SKU_ID, skuName: 'Google Workspace Business Standard' })),
      ...(u.searchParams.get('pageToken') !== 'p2' && list.length > 2 ? { nextPageToken: 'p2' } : {}),
    }
  })
  return { f, asked }
}

/** Microsoft 토큰 · subscribedSkus · users */
function microsoft(emails: string[]): SeatFetch {
  return vi.fn(async (req) => {
    if (req.method === 'POST') return { token_type: 'Bearer', access_token: 'ms-token' }
    if (req.url.endsWith('/subscribedSkus')) {
      return { value: [{ skuId: MS_SKU, skuPartNumber: 'ENTERPRISEPACK', consumedUnits: emails.length, prepaidUnits: { enabled: 25 }, appliesTo: 'User' }] }
    }
    return { value: emails.map((mail) => ({ id: mail, mail, userPrincipalName: mail, assignedLicenses: [{ skuId: MS_SKU.toUpperCase(), disabledPlans: [] }] })) }
  })
}

const said: string[] = []
let softwareId = ''
let planId = ''
const person = async (name: string, email: string, status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT' = 'ACTIVE') =>
  (await prisma.person.create({ data: { name, email, status } })).id

beforeEach(async () => {
  await cleanDb()
  said.length = 0
  for (const level of ['info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
  }
  process.env.DATA_ENCRYPTION_KEY = randomBytes(32).toString('base64')
  await prisma.user.upsert({ where: { id: SU }, create: { id: SU, name: '시트 연동 테스트 최고', email: `${SU}@example.com`, role: 'SUPERADMIN' }, update: {} })
  const sw = await prisma.software.create({ data: { name: 'Pixelwave 오피스', type: 'SAAS' } })
  softwareId = sw.id
  planId = (await prisma.licensePlan.create({ data: { softwareId, name: 'Business Standard', seatTotal: 2 } })).id
})
afterAll(async () => {
  await cleanDb()
  await prisma.user.deleteMany({ where: { id: SU } })
})
afterEach(() => {
  vi.restoreAllMocks()
  delete process.env.DATA_ENCRYPTION_KEY
})

const alerts: string[] = []
const alert = async (t: string) => { alerts.push(t) }
const accountsOf = () => prisma.softwareAccount.findMany({ where: { planId }, orderBy: { createdAt: 'asc' } })

/** 연결 정보 저장 → 첫 수집(SKU 를 읽어 옴) → 플랜 연결 */
async function connectGoogle(f: SeatFetch) {
  await upsertSeatConnection(su, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: '첫 연결' }, f, NOW)
  await runSeatSync(f, alert, NOW)
  await updatePlanSeatSku(admin, { planId, provider: 'GOOGLE', skuKey: SKU_KEY })
}

describe('연결 정보 (13-349 ③)', () => {
  it('최고 관리자가 아니거나 기능이 꺼져 있으면 404', async () => {
    const { f } = google(() => [])
    await expect(upsertSeatConnection(admin, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: 'x' }, f)).rejects.toBeInstanceOf(NotFound)
    await expect(upsertSeatConnection(asSuper(SU), { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: 'x' }, f)).rejects.toBeInstanceOf(NotFound)
    expect(await listSeatConnections(asSuper(SU))).toEqual([])
    expect(await prisma.seatSyncConnection.count()).toBe(0)
  })

  it('저장 — 서비스 계정 키 · 클라이언트 암호는 DB 평문 · 응답 · dto · 변경 이력 · 로그에 없고 끝 4자리만', async () => {
    const { f } = google(() => [])
    expect(await upsertSeatConnection(su, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: '첫 연결' }, f, NOW)).toEqual({ hint: '····ab12', missing: [] })
    expect(await upsertSeatConnection(su, { provider: 'MICROSOFT', values: MS_VALUES, reason: '첫 연결' }, microsoft([]), NOW)).toEqual({ hint: '····cd34', missing: [] })
    const rows = await prisma.seatSyncConnection.findMany()
    for (const r of rows) {
      expect(r.sealed).not.toContain('PRIVATE KEY')
      expect(r.sealed).not.toContain(MS_SECRET)
      expect(r.sealed).not.toContain('license-admin@example.com')
    }
    const dto = JSON.stringify(await listSeatConnections(su, NOW))
    for (const secret of ['PRIVATE KEY', MS_SECRET, 'keyid00ab12', MS_VALUES.clientId, 'license-admin@example.com']) expect(dto).not.toContain(secret)
    expect(dto).toContain('····ab12')
    const logs = JSON.stringify(await prisma.changeLog.findMany({ where: { entityId: { startsWith: 'seatSync.' } } }))
    for (const secret of ['PRIVATE KEY', MS_SECRET, 'keyid00ab12']) expect(logs).not.toContain(secret)
    expect(said.join('\n')).not.toContain(MS_SECRET)
  })

  it('확인에 실패하면 저장하지 않는다 · 변경 사유 필수 · 꼴이 틀리면 칸 이름만', async () => {
    const { f } = google(() => [], { fail: 403 })
    await expect(upsertSeatConnection(su, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: '연결' }, f)).rejects.toBeInstanceOf(Invalid)
    await expect(upsertSeatConnection(su, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: ' ' }, google(() => []).f)).rejects.toBeInstanceOf(Invalid)
    await expect(upsertSeatConnection(su, { provider: 'MICROSOFT', values: { ...MS_VALUES, tenantId: 'x' }, reason: '연결' }, microsoft([])))
      .rejects.toThrow('테넌트 ID')
    expect(await prisma.seatSyncConnection.count()).toBe(0)
  })

  it('지우기 — 변경 사유 필수, 그 공급자의 확인 필요 줄도 지운다', async () => {
    const { f } = google(() => ['ghost@example.com'])
    await connectGoogle(f)
    await runSeatSync(f, alert, NOW)
    expect(await prisma.seatSyncUnmatched.count()).toBe(1)
    await deleteSeatConnection(su, { provider: 'GOOGLE', reason: '연동 중지' })
    expect(await prisma.seatSyncConnection.count()).toBe(0)
    expect(await prisma.seatSyncUnmatched.count()).toBe(0)
  })
})

describe('하루 수집 → 할당 · 해제 · 확인 필요 (13-349 ④ ⑤ ⑥)', () => {
  it('연결하지 않은 SKU 는 읽기만 — 할당 없이 "연결 안 된 라이선스"', async () => {
    const mina = await person('김미나', 'mina@example.com')
    const { f } = google(() => ['mina@example.com'])
    await upsertSeatConnection(su, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: '연결' }, f, NOW)
    await runSeatSync(f, alert, NOW)
    expect(await accountsOf()).toEqual([])
    expect((await listSeatChecks(admin)).unlinked).toEqual(['Google Workspace · Google Workspace Business Standard'])
    expect(mina).toBeTruthy()
  })

  it('하루 수집 — 쪽 넘김 끝까지, 자동 할당 · 그대로 · 사람 없음 · 이메일 중복 · 퇴사자는 손대지 않음, 변경 이력 한 건씩 "자동 수집"', async () => {
    const mina = await person('김미나', 'mina@example.com')
    const jun = await person('박준', 'Jun@Example.com', 'ON_LEAVE')
    const left = await person('이도윤', 'left@example.com', 'LEFT')
    await person('최하늘', 'sky@example.com')
    // 퇴사자는 원장에 열린 할당이 있다 — 회수 대기 그대로
    const leftAcc = await prisma.softwareAccount.create({ data: { softwareId, planId, personId: left, consumesSeat: true } })
    let today = ['mina@example.com', 'jun@example.com', 'left@example.com', 'ghost@example.com']
    const { f, asked } = google(() => today)
    await connectGoogle(f)
    const r = await runSeatSync(f, alert, NOW)
    expect(r.GOOGLE).toMatchObject({ ok: true, users: 4, assigned: 2, released: 0, unmatched: 1 })
    // 상한 2 인데 퇴사자 포함 3 — 막지 않고 "시트 초과" 로 센다
    expect(r.GOOGLE!.over).toBe(1)
    // 조회는 GET 만, POST 는 토큰 끝점만
    expect(asked.filter((a) => a.method !== 'GET').every((a) => a.url === 'https://oauth2.googleapis.com/token')).toBe(true)
    expect(asked.some((a) => a.url.includes('pageToken=p2'))).toBe(true)

    const rows = await accountsOf()
    expect(rows.map((a) => a.personId).sort()).toEqual([left, mina, jun].sort())
    expect(rows.find((a) => a.personId === mina)).toMatchObject({ autoProvider: 'GOOGLE', autoOff: false, consumesSeat: true, isAdmin: false })
    expect(rows.find((a) => a.id === leftAcc.id)).toMatchObject({ status: 'ACTIVE', autoProvider: null })
    const logs = await prisma.changeLog.findMany({ where: { entity: 'software_account', type: 'ACCOUNT_ASSIGN' } })
    expect(logs).toHaveLength(2)
    expect(logs.every((l) => l.source === 'collect' && l.actorId === null)).toBe(true)

    const checks = await listSeatChecks(admin)
    expect(checks.rows).toMatchObject([{ email: 'ghost@example.com', reason: 'NO_PERSON', skuName: 'Google Workspace Business Standard' }])
    expect(await countSeatChecks(admin)).toBe(1)
    // 대시보드 오늘 할 일 "시트 확인 필요"(13-376 ④ · 리뷰 R-308) — 같은 줄 수, 사유는 있는 것만
    expect((await countSeatChecksToday(admin))?.count).toBe(1)
    expect(await countSeatChecksToday({ ...admin, features: new Set(DEFAULT_ON) })).toBeNull()

    // 다음 날 — 박준이 빠졌다 → 자동 해제. 김미나는 그대로
    today = ['mina@example.com', 'left@example.com', 'ghost@example.com']
    const r2 = await runSeatSync(f, alert, new Date(NOW.getTime() + 86_400_000))
    expect(r2.GOOGLE).toMatchObject({ ok: true, assigned: 0, released: 1 })
    expect((await prisma.softwareAccount.findFirst({ where: { personId: jun, planId } }))!.status).toBe('RELEASED')
    expect(await prisma.changeLog.count({ where: { type: 'ACCOUNT_RELEASE', source: 'collect' } })).toBe(1)
    // 확인 필요 줄은 처음 보인 시각을 이어받는다
    expect((await prisma.seatSyncUnmatched.findFirstOrThrow()).firstSeenAt.toISOString()).toBe(NOW.toISOString())
  })

  it('직접 수정한 자동 할당은 덮지도 해제하지도 않고 "연동에 없음" 으로 · 직접 넣은 할당도 같다', async () => {
    const mina = await person('김미나', 'mina@example.com')
    const hana = await person('정하나', 'hana@example.com')
    const manual = await prisma.softwareAccount.create({ data: { softwareId, planId, personId: hana, consumesSeat: true } })
    let today = ['mina@example.com', 'hana@example.com']
    const { f } = google(() => today)
    await connectGoogle(f)
    await runSeatSync(f, alert, NOW)
    const auto = (await prisma.softwareAccount.findFirstOrThrow({ where: { personId: mina, planId } }))
    await updateAccount(admin, { id: auto.id, version: auto.version, loginId: 'mina.k' })
    expect((await prisma.softwareAccount.findUniqueOrThrow({ where: { id: auto.id } })).autoOff).toBe(true)
    // dto 의 "자동" 표시도 사라진다
    const list = await listAccounts(admin, { softwareId })
    expect(JSON.stringify(list)).not.toContain('"auto"')

    today = ['ghost@example.com']
    const r = await runSeatSync(f, alert, NOW)
    expect(r.GOOGLE).toMatchObject({ released: 0, missing: 2 })
    const after = await prisma.softwareAccount.findMany({ where: { id: { in: [auto.id, manual.id] } } })
    expect(after.every((a) => a.status === 'ACTIVE' && a.autoMissingAt !== null)).toBe(true)
    // 기존 "확인 필요" 건수에 합쳐진다(새 원 없음) — "연동에 없음" 둘 + "사람 없음"(ghost) 하나
    expect(await countReclaimPending(admin)).toBe(3)
    // 대시보드 오늘 할 일 "회수 대기 계정"(13-376 ④) 은 계정 줄만 센다 — 업무 도구 줄은 "시트 확인 필요" 로 따로
    expect(await countReclaimToday(admin)).toEqual({ count: 2, reasons: ['MISSING'] })
  })

  it('빈 응답인 날은 아무것도 해제하지 않는다', async () => {
    const mina = await person('김미나', 'mina@example.com')
    let today = ['mina@example.com']
    const { f } = google(() => today)
    await connectGoogle(f)
    await runSeatSync(f, alert, NOW)
    today = []
    const r = await runSeatSync(f, alert, NOW)
    expect(r.GOOGLE).toMatchObject({ ok: true, released: 0 })
    expect((await prisma.softwareAccount.findFirstOrThrow({ where: { personId: mina } })).status).toBe('ACTIVE')
  })

  it('실패 — 이유 코드만 기록 · 경보 한 줄 · 할당 그대로, 외부 연동 줄 실패 일수', async () => {
    const { f } = google(() => [])
    await upsertSeatConnection(su, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: '연결' }, f, NOW)
    alerts.length = 0
    const r = await runSeatSync(google(() => [], { fail: 401 }).f, alert, NOW)
    expect(r.GOOGLE).toEqual({ ok: false, failReason: 'AUTH' })
    const run = await prisma.seatSyncRun.findFirstOrThrow({ where: { ok: false } })
    expect(run.failReason).toBe('AUTH')
    expect(alerts).toEqual([expect.stringContaining('Google Workspace · AUTH')])
    expect(alerts.join()).not.toContain('example.com')
    const rows = await listSeatConnections(su, new Date(NOW.getTime() + 3 * 86_400_000))
    expect(rows.find((x) => x.provider === 'GOOGLE')!.failDays).toBe(3)
  })

  it('Microsoft — users $select assignedLicenses · subscribedSkus, SKU 는 소문자로 맞춘다', async () => {
    const mina = await person('김미나', 'mina@example.com')
    const f = microsoft(['mina@example.com'])
    await upsertSeatConnection(su, { provider: 'MICROSOFT', values: MS_VALUES, reason: '연결' }, f, NOW)
    await runSeatSync(f, alert, NOW)
    expect(await prisma.seatSyncSku.findFirstOrThrow({ where: { provider: 'MICROSOFT' } })).toMatchObject({ skuKey: MS_SKU, purchased: 25 })
    await updatePlanSeatSku(admin, { planId, provider: 'MICROSOFT', skuKey: MS_SKU })
    expect((await runSeatSync(f, alert, NOW)).MICROSOFT).toMatchObject({ ok: true, assigned: 1 })
    expect((await prisma.softwareAccount.findFirstOrThrow({ where: { personId: mina } })).autoProvider).toBe('MICROSOFT')
  })
})

describe('확인 필요에서 사람 연결 · 플랜 연동 라이선스', () => {
  it('연결하면 같은 트랜잭션에서 할당 · 줄이 빠지고 다음 수집도 다시 묻지 않는다', async () => {
    const mina = await person('김미나', 'mina@example.com')
    const { f } = google(() => ['mina.kim@example.com'])
    await connectGoogle(f)
    await runSeatSync(f, alert, NOW)
    expect(await countSeatChecks(admin)).toBe(1)
    expect(await assignSeatEmail(admin, { email: 'Mina.Kim@example.com', personId: mina }, NOW)).toEqual({ assigned: 1 })
    expect(await countSeatChecks(admin)).toBe(0)
    expect((await prisma.softwareAccount.findFirstOrThrow({ where: { personId: mina } })).autoProvider).toBe('GOOGLE')
    const r = await runSeatSync(f, alert, NOW)
    expect(r.GOOGLE).toMatchObject({ unmatched: 0, assigned: 0, kept: 1 })
  })

  it('한 SKU 는 한 플랜에만 — 다른 플랜 선택지는 비활성(이유는 플랜 이름)', async () => {
    // Google 은 할당이 하나라도 있어야 SKU 가 응답에 보인다
    const { f } = google(() => ['ghost@example.com'])
    await connectGoogle(f)
    const other = await prisma.licensePlan.create({ data: { softwareId, name: 'Business Plus' } })
    const choices = await listSeatSkuChoices(admin, other.id)
    expect(choices!.options).toMatchObject([{ skuKey: SKU_KEY, takenBy: 'Pixelwave 오피스 · Business Standard', label: 'Google Workspace Business Standard · 할당 1' }])
    await expect(updatePlanSeatSku(admin, { planId: other.id, provider: 'GOOGLE', skuKey: SKU_KEY })).rejects.toThrow('이미 다른 플랜')
    expect((await listSeatSkuChoices(admin, planId))!.current).toBe(SKU_KEY)
    // 기능이 꺼져 있으면 칸을 숨긴다
    expect(await listSeatSkuChoices(asCtx('u-admin', OLD_ADMIN), planId)).toBeNull()
  })
})

describe('기본 플랜만 있는 소프트웨어 (13-351, 리뷰 R-295)', () => {
  it('기본 플랜에 연결 → 하루 수집이 그 소프트웨어 할당에 반영 · 플랜을 더한 뒤에도 연결은 기본 플랜에 남음', async () => {
    const mina = await person('김미나', 'mina@example.com')
    const { f } = google(() => ['mina@example.com'])
    await upsertSeatConnection(su, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: '첫 연결' }, f, NOW)
    await runSeatSync(f, alert, NOW)
    // 등록 — 기본 플랜 id 를 돌려준다. 등록 창 칸 값은 플랜 없이(current null)
    const made = await createSoftware(admin, { name: 'Docuworks 문서', vendor: null, type: 'SAAS', note: null })
    expect(made.defaultPlanId).toBeTruthy()
    expect((await listSeatSkuChoices(admin, null))!.current).toBeNull()
    expect(await findSoftwareSeatAuto(admin, made.id)).toBeNull()
    // 플랜 수정과 같은 저장 함수로 기본 플랜에 연결
    await updatePlanSeatSku(admin, { planId: made.defaultPlanId, provider: 'GOOGLE', skuKey: SKU_KEY })
    expect((await listSeatSkuChoices(admin, made.defaultPlanId))!.current).toBe(SKU_KEY)
    // 다른 플랜이 같은 라이선스를 가져가려 하면 서버가 거절
    await expect(updatePlanSeatSku(admin, { planId, provider: 'GOOGLE', skuKey: SKU_KEY })).rejects.toThrow('이미 다른 플랜에 연결된 라이선스입니다.')

    await runSeatSync(f, alert, NOW)
    const acc = await prisma.softwareAccount.findFirstOrThrow({ where: { personId: mina, planId: made.defaultPlanId } })
    expect(acc).toMatchObject({ softwareId: made.id, autoProvider: 'GOOGLE', status: 'ACTIVE' })
    expect(await findSoftwareSeatAuto(admin, made.id)).toEqual({ provider: 'GOOGLE', syncedAt: NOW.toISOString() })

    // 플랜을 처음 더해도 연결은 기본 플랜에 남는다(③)
    await createPlan(admin, { softwareId: made.id, name: 'Plus', seatTotal: null, unitPrice: null, unitPriceMonths: null, currency: null })
    expect((await prisma.seatSyncSku.findFirstOrThrow({ where: { skuKey: SKU_KEY } })).planId).toBe(made.defaultPlanId)
    expect(await findSoftwareSeatAuto(admin, made.id)).toMatchObject({ provider: 'GOOGLE' })
  })

  it('기능이 꺼져 있으면 "자동" 태그 값이 없다', async () => {
    expect(await findSoftwareSeatAuto(asCtx('u-admin', OLD_ADMIN), softwareId)).toBeNull()
  })
})

describe('빈 기본 플랜에 연동 라이선스가 연결된 채 플랜을 더함 (13-351 ③)', () => {
  it('계정 · 지난 달 기록이 없어도 기본 플랜을 지우지 않는다 — 연결이 남는다', async () => {
    const { f } = google(() => [])
    await upsertSeatConnection(su, { provider: 'GOOGLE', values: GOOGLE_VALUES, reason: '첫 연결' }, f, NOW)
    const sw = await createSoftware(admin, { name: 'Sketchline 디자인', vendor: null, type: 'SAAS', note: null })
    await prisma.seatSyncSku.create({ data: { provider: 'GOOGLE', skuKey: 'Google-Apps/e2e-empty', name: 'Essentials', assigned: 0, lastSeenAt: NOW } })
    await updatePlanSeatSku(admin, { planId: sw.defaultPlanId, provider: 'GOOGLE', skuKey: 'Google-Apps/e2e-empty' })
    await createPlan(admin, { softwareId: sw.id, name: 'Plus', seatTotal: null, unitPrice: null, unitPriceMonths: null, currency: null })
    expect(await prisma.licensePlan.findUnique({ where: { id: sw.defaultPlanId } })).not.toBeNull()
    expect((await prisma.seatSyncSku.findFirstOrThrow({ where: { skuKey: 'Google-Apps/e2e-empty' } })).planId).toBe(sw.defaultPlanId)
  })
})
