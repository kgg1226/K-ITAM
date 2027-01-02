// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { createSoftware } from '@/modules/account/service'
import { createContract } from '@/modules/cost/service'
import { registerAsset } from '@/modules/lifecycle/service'
import { upsertHwSupport } from '@/modules/eol/service'
import { createPerson } from '@/modules/directory/service'
import { countDueSoon, getExpiryDigest, listDueSoon, runDailyExpiry } from '../service'
import TodayExpiry from '../pages/today-expiry'
import { panelsOf } from '@/core/slots'
import { SYSTEM_CTX } from '@/core/domain/auth/ctx'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const user: Ctx = asUser('u-user')

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

function day(n: number): string {
  const d = new Date(`${kstToday()}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

/** 보안 지원이 끝난 OS 가 깔린 자산 + 올릴 수 있는 상위 OS. 판정이 UPGRADE 가 된다. */
async function eolAsset(name: string) {
  const a = await registerAsset(SYSTEM_CTX, {
    name, serial: null, classId: null, attrs: {},
    model: 'Nova T14', osProduct: 'windows', osRelease: '10-22h2', osEdition: '',
    warrantyUntil: null, eolUntil: null,
  })
  await prisma.osEol.createMany({
    data: [
      { product: 'windows', release: '10-22h2', edition: '', label: '10 22H2',
        eolDate: new Date(`${day(-30)}T00:00:00Z`) },
      { product: 'windows', release: '11-24h2', edition: 'w', label: '11 24H2 (W)',
        eolDate: new Date(`${day(400)}T00:00:00Z`) },
    ],
    skipDuplicates: true,
  })
  await upsertHwSupport(SYSTEM_CTX, { model: 'Nova T14', maxOs: 'windows 11-24h2' })
  return a
}

async function warrantyAsset(name: string, on: string) {
  return registerAsset(SYSTEM_CTX, {
    name, serial: null, classId: null, attrs: {},
    model: null, osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: on, eolUntil: null,
  })
}

async function contract(name: string, endDate: string) {
  const sw = await createSoftware(SYSTEM_CTX, {
    name: `${name} SW`, vendor: null, type: 'SAAS', note: null,
  })
  return createContract(SYSTEM_CTX, {
    name, vendor: null, cycle: 'ANNUAL', amount: '1200000', currency: 'KRW',
    startDate: day(-200), endDate, renewDate: null, autoRenew: false,
    softwareIds: [sw.id],
  })
}

describe('하루치 모으기', () => {
  it('보증·갱신·회수를 갈라서 센다', async () => {
    await warrantyAsset('노트북 A', day(10))
    await contract('곧 갱신', day(20))

    const d = await getExpiryDigest(SYSTEM_CTX)
    expect(d.on).toBe(kstToday())
    expect(d.warranty).toHaveLength(1)
    expect(d.renewal).toHaveLength(1)
    expect(d.reclaim).toHaveLength(0)
    expect(d.total).toBe(2)
    // 종류마다 할 일이 다르므로 한 덩어리로 섞지 않는다.
    expect(d.warranty[0]!.label).toContain('노트북 A')
    expect(d.renewal[0]!.label).toBe('곧 갱신')
  })

  it('갱신이 지난 계약은 올리고, 이미 만료된 무상 수리는 올리지 않는다(03-flows 13 "갱신이 지난 계약", 13-451 · 리뷰 R-416)', async () => {
    await warrantyAsset('지난 보증', day(-40))
    await warrantyAsset('어제 보증', day(-1))
    await warrantyAsset('오늘 보증', day(0))
    await contract('지난 갱신', day(-3))
    const d = await getExpiryDigest(SYSTEM_CTX)
    expect(d.warranty.map((w) => [w.label.split(' ').slice(1).join(' '), w.days])).toEqual([['오늘 보증', 0]])
    expect(d.renewal.map((r) => [r.label, r.days])).toEqual([['지난 갱신', -3]])
  })

  it('이미 만료된 무상 수리만 있는 날에는 알림을 보내지 않는다(13-451)', async () => {
    await warrantyAsset('지난 보증', day(-5))
    const r = await runDailyExpiry(SYSTEM_CTX)
    expect(r).toEqual({ total: 0, notified: false })
    expect(await prisma.notificationLog.count({ where: { kind: 'EXPIRY_DAILY' } })).toBe(0)
  })

  it('창 밖의 것은 올리지 않는다', async () => {
    await warrantyAsset('먼 보증', day(200))
    await contract('먼 갱신', day(200))
    const d = await getExpiryDigest(SYSTEM_CTX)
    expect(d.total).toBe(0)
  })

  it('창은 종류마다 — 계약 갱신 90일(RENEW_SOON_DAYS), 보증 만료 60일(03-decisions 13-103)', async () => {
    await warrantyAsset('보증 45일', day(45))
    await warrantyAsset('보증 75일', day(75))
    await contract('갱신 75일', day(75))
    await contract('갱신 89일', day(89))
    await contract('갱신 95일', day(95))
    const d = await getExpiryDigest(SYSTEM_CTX)
    expect(d.warranty.map((w) => w.label)).toEqual([expect.stringContaining('보증 45일')])
    expect(d.renewal.map((r) => r.label).sort()).toEqual(['갱신 75일', '갱신 89일'])
  })

  it('폐기된 자산은 세지 않는다', async () => {
    const a = await warrantyAsset('폐기될 것', day(10))
    await prisma.asset.update({ where: { id: a.id }, data: { opStatus: 'DISPOSED' } })
    const d = await getExpiryDigest(SYSTEM_CTX)
    expect(d.warranty).toHaveLength(0)
  })

  it('비용 권한이 없으면 계약만 빠지고 나머지는 남는다', async () => {
    await warrantyAsset('노트북 B', day(10))
    await contract('비용 권한 필요', day(20))

    // 던지면 보증까지 함께 사라진다. 볼 수 있는 것만 담아야 한다.
    const d = await getExpiryDigest(user)
    expect(d.warranty).toHaveLength(1)
    expect(d.renewal).toHaveLength(0)
  })
})

describe('하루 한 통', () => {
  it('셋을 모아 한 통으로 남긴다', async () => {
    await warrantyAsset('노트북 C', day(5))
    await contract('갱신 임박', day(15))

    const r = await runDailyExpiry(SYSTEM_CTX)
    expect(r.total).toBe(2)
    expect(r.notified).toBe(true)

    const rows = await prisma.notificationLog.findMany()
    expect(rows).toHaveLength(1)
    const n = rows[0]!
    expect(n.kind).toBe('EXPIRY_DAILY')
    expect(n.result).toBe('PENDING')
    expect(n.title).toContain('2건')
    // 본문을 함께 저장한다 — 나중에 조립하면 그때의 내용이 남지 않는다.
    expect(n.body).toContain('노트북 C')
    expect(n.body).toContain('갱신 임박')
    expect(n.body).toContain('[무상 수리 만료]')
    expect(n.body).toContain('[회수 대기]')
    // 날짜는 화면 꼴 yyyy/mm/dd — 기준일과 각 줄(03-decisions 13-48, design-system "날짜")
    const slash = (iso: string) => iso.replaceAll('-', '/')
    expect(n.body).toContain(`${slash(kstToday())} 기준으로`)
    expect(n.body).toContain(`노트북 C — ${slash(day(5))}`)
    expect(n.body).toContain(`갱신 임박 — ${slash(day(15))}`)
    expect(n.body).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    // 남은 날은 사건의 말을 앞에 — "D-15" 가 아니다(03-decisions 13-104)
    expect(n.body).toContain(`노트북 C — ${slash(day(5))} (만료 5일 전)`)
    expect(n.body).toContain(`갱신 임박 — ${slash(day(15))} (갱신 15일 전)`)
    expect(n.body).not.toMatch(/D[-+]\d/)
  })

  it('같은 날 두 번 돌아도 한 통만 남는다', async () => {
    await warrantyAsset('노트북 D', day(5))

    const a = await runDailyExpiry(SYSTEM_CTX)
    const b = await runDailyExpiry(SYSTEM_CTX)
    expect(a.notified).toBe(true)
    // 스케줄러가 두 번 돌거나 배포 중 두 컨테이너가 겹쳐도 DB 가 막는다.
    expect(b.notified).toBe(false)
    expect(await prisma.notificationLog.count()).toBe(1)
  })

  it('지원 종료가 하루치에 함께 들어온다', async () => {
    await eolAsset('낡은 노트북')
    const d = await getExpiryDigest(SYSTEM_CTX)
    expect(d.eol).toHaveLength(1)
    expect(d.eol[0]!.label).toContain('10 22H2')
    expect(d.eol[0]!.label).toContain('OS 업그레이드 필요')
    expect(d.total).toBe(1)
  })

  it('판정 보류는 알림에 넣지 않는다 — 할 일이 아니라 등록할 일이다', async () => {
    // 모델을 모르는 자산. 화면에서는 보류로 뜨지만 알림에는 오지 않는다.
    await registerAsset(SYSTEM_CTX, {
      name: '모델 미등록', serial: null, classId: null, attrs: {},
      model: '모르는 모델', osProduct: 'windows', osRelease: '10-22h2', osEdition: '',
      warrantyUntil: null, eolUntil: null,
    })
    await prisma.osEol.create({
      data: { product: 'windows', release: '10-22h2', edition: '', label: '10 22H2',
              eolDate: new Date(`${day(-30)}T00:00:00Z`) },
    })
    const d = await getExpiryDigest(SYSTEM_CTX)
    expect(d.eol).toEqual([])
    expect(d.total).toBe(0)
  })

  it('지원 종료도 한 통에 묶인다', async () => {
    await eolAsset('낡은 노트북')
    await warrantyAsset('보증 만료', day(10))
    const r = await runDailyExpiry(SYSTEM_CTX)
    expect(r.total).toBe(2)
    expect(r.notified).toBe(true)

    const row = await prisma.notificationLog.findFirstOrThrow({ where: { kind: 'EXPIRY_DAILY' } })
    expect(row.body).toContain('[보안 지원 종료]')
    expect(row.body).toContain('10 22H2')
    expect(row.title).toContain('2건')
  })

  it('챙길 것이 없으면 알림을 만들지 않는다', async () => {
    const r = await runDailyExpiry(SYSTEM_CTX)
    expect(r.total).toBe(0)
    expect(r.notified).toBe(false)
    expect(await prisma.notificationLog.count()).toBe(0)
  })
})

describe('대시보드 곧 만료(screens.md "대시보드", 단계 U-7b)', () => {
  /** 30일 안의 보증 다섯 · 창 밖 보증 하나(40일), 90일 안의 계약 셋(13-446 — 예전 30일 창에서는 D45 가 창 밖이었다) */
  async function seed() {
    for (const n of [1, 3, 5, 15, 25, 40]) await warrantyAsset(`보증 D${n}`, day(n))
    await contract('계약 D10', day(10))
    await contract('계약 D28', day(28))
    await contract('계약 D45', day(45))
  }

  it('보증 · 계약을 가까운 순으로 섞어 다섯 줄 — 계약은 계약으로, 보증은 자산으로 간다', async () => {
    await seed()
    const rows = await listDueSoon(asCtx('u-admin', OLD_ADMIN))
    expect(rows.map((r) => [r.kind, r.days])).toEqual([
      ['WARRANTY', 1], ['WARRANTY', 3], ['WARRANTY', 5], ['CONTRACT', 10], ['WARRANTY', 15],
    ])
    expect(rows[0]!.label).toContain('보증 D1')
    expect(rows[0]!.on).toBe(day(1))
    expect(rows[3]!.label).toBe('계약 D10')
    const c = await prisma.contract.findFirstOrThrow({ where: { name: '계약 D10' } })
    expect(rows[3]!.id).toBe(c.id)
  })

  it('비용 조회 권한이 없으면 계약 줄이 없다 — 계약을 읽지도 않는다(listRenewals 는 권한 없이 부르면 막힌다)', async () => {
    await seed()
    const rows = await listDueSoon(user)
    expect(rows.map((r) => [r.kind, r.days])).toEqual([
      ['WARRANTY', 1], ['WARRANTY', 3], ['WARRANTY', 5], ['WARRANTY', 15], ['WARRANTY', 25],
    ])
  })

  it('오늘 할 일 "계약 갱신" · "무상 수리 만료" 두 항목 — 계약이 먼저, 각 숫자와 같은 조건의 목록을 연다(13-446 · 리뷰 R-416)', async () => {
    await seed()
    // 계약 90일 안 셋(D10 · D28 · D45), 무상 수리 30일 안 다섯(D1 · D3 · D5 · D15 · D25)
    expect(await countDueSoon(asCtx('u-admin', OLD_ADMIN))).toEqual({ contracts: { total: 3, past: 0 }, warranty: 5 })
    const card = await TodayExpiry({ ctx: asCtx('u-admin', OLD_ADMIN), locale: 'ko' })
    expect(card.map((c) => [c.label, c.count, c.sub, c.href])).toEqual([
      ['계약 갱신', 3, '90일 안', '/ko/contracts?state=renew'],
      ['무상 수리 만료', 5, '30일 안', '/ko/assets?due=warranty'],
    ])
    // 숫자의 원은 회색이다 — 의미색 · 주황 숫자를 쓰지 않는다
    expect(card.every((c) => !c.tone && !c.numWarn)).toBe(true)
  })

  it('계약 갱신 — 90일 · 지난 것은 들고 91일은 빠지며, 지난 것이 있으면 "90일 안 · 지남 n"', async () => {
    await contract('계약 D90', day(90))
    await contract('계약 D91', day(91))
    await contract('계약 지남', day(-2))
    const admin = asCtx('u-admin', OLD_ADMIN)
    expect((await countDueSoon(admin)).contracts).toEqual({ total: 2, past: 1 })
    const card = await TodayExpiry({ ctx: admin, locale: 'ko' })
    expect(card[0]).toMatchObject({ label: '계약 갱신', count: 2, sub: '90일 안 · 지남 1' })
    // 곧 만료 — 지난 계약이 맨 위, 91일은 없다
    expect((await listDueSoon(admin)).map((r) => [r.label, r.days])).toEqual([['계약 지남', -2], ['계약 D90', 90]])
  })

  it('무상 수리 만료 — 오늘 · 30일은 들고 어제 · 31일은 빠진다(13-451). 곧 만료에도 어제 만료가 없다', async () => {
    for (const n of [-1, 0, 30, 31]) await warrantyAsset(`보증 D${n}`, day(n))
    const admin = asCtx('u-admin', OLD_ADMIN)
    expect((await countDueSoon(admin)).warranty).toBe(2)
    expect((await listDueSoon(admin)).map((r) => r.days)).toEqual([0, 30])
    const card = await TodayExpiry({ ctx: admin, locale: 'ko' })
    expect(card[1]).toMatchObject({ label: '무상 수리 만료', count: 2, sub: '30일 안' })
  })

  it('비용 조회 권한이 없으면 "계약 갱신" 항목이 없다 — 0 도 아니다, 계약을 읽지도 않는다(리뷰 R-63 가)', async () => {
    await seed()
    // "계약 0" 은 "계약이 없다" 로 읽히고, 권한 없는 사람에게 계약의 있고 없음을 알리는 값이 된다
    expect(await countDueSoon(user)).toEqual({ contracts: null, warranty: 5 })
    const card = await TodayExpiry({ ctx: user, locale: 'ko' })
    expect(card.map((c) => [c.label, c.count, c.sub])).toEqual([['무상 수리 만료', 5, '30일 안']])
    expect(card.some((c) => c.sub.includes('계약') || c.label.includes('계약'))).toBe(false)
  })

  it('0건이어도 두 항목을 돌려준다(13-377) — 무엇을 세는지 보조 설명이 남는다', async () => {
    const card = await TodayExpiry({ ctx: asCtx('u-admin', OLD_ADMIN), locale: 'ko' })
    expect(card.map((c) => [c.label, c.count, c.sub])).toEqual([['계약 갱신', 0, '90일 안'], ['무상 수리 만료', 0, '30일 안']])
  })

  it('곧 만료(expiry) · 최근 변경(asset-map) 두 조각이 dashboard.soon 에 순서대로 놓인다', () => {
    expect(panelsOf(user, 'dashboard.soon').map((p) => p.order)).toEqual([10, 20])
  })
})

describe('대시보드 곧 만료 — 외부 인력 종료 예정(03-flows 39, 리뷰 R-254)', () => {
  it('30일 안 · 지난 외부 인력이 "이름 · 소속 업체" 로 섞이고, directory 수정이 아니면 없다', async () => {
    const admin = asCtx('u-admin', OLD_ADMIN)
    await warrantyAsset('보증 D5', day(5))
    const p = await createPerson(admin, { email: 'ext.due@example.com', name: '외부자', orgId: null, jobRoleId: null, employment: 'EXTERNAL', vendor: '예시파트너스', endsOn: day(-2) })
    await createPerson(admin, { email: 'ext.far@example.com', name: '먼외부', orgId: null, jobRoleId: null, employment: 'EXTERNAL', endsOn: day(40) })
    const rows = await listDueSoon(admin)
    expect(rows.map((r) => [r.kind, r.days])).toEqual([['EXTERNAL', -2], ['WARRANTY', 5]])
    expect(rows[0]).toMatchObject({ id: p.id, label: '외부자 · 예시파트너스', on: day(-2) })
    expect((await listDueSoon(user)).map((r) => r.kind)).toEqual(['WARRANTY'])
  })
})
