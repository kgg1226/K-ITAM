// 대시보드 "최근 변경"(screens.md "대시보드", 05-questions U7-7, 단계 U-7b). DB 를 쓰는 테스트다.
// 테스트는 층 검사의 예외라 밑자료를 prisma 와 아래 층 모듈의 service 로 직접 만든다. 시각은 만든 뒤 고정한다 —
// 같은 밀리초에 두 건이 생겨 순서가 흔들리지 않게.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { registerAsset, runAction } from '@/modules/lifecycle/service'
import { reportLoss } from '@/modules/loss/service'
import { assignAccount, createSoftware, releaseAccount } from '@/modules/account/service'
import { listRecentChanges } from '../service'
import { OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const NOW = new Date('2026-11-24T03:00:00Z') // KST 12:00
const ago = (min: number) => new Date(NOW.getTime() - min * 60_000)

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function asset(name: string) {
  return registerAsset(admin, {
    name, serial: null, classId: null, attrs: {},
    model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
  })
}

const seat = (softwareId: string, planId: string, personId: string) => ({
  softwareId, planId, personId, isAdmin: false, consumesSeat: true, isShared: false, sharedAccountResponsibleId: null, loginId: null,
})

/** 마지막으로 생긴 자산 이력 · 변경 기록의 시각을 고친다 */
async function lastEventAt(type: string, at: Date) {
  const e = await prisma.assetEvent.findFirstOrThrow({ where: { type: type as never }, orderBy: { seq: 'desc' } })
  await prisma.assetEvent.update({ where: { id: e.id }, data: { occurredAt: at } })
}
async function lastChangeAt(type: string, at: Date) {
  const c = await prisma.changeLog.findFirstOrThrow({ where: { type }, orderBy: { at: 'desc' } })
  await prisma.changeLog.update({ where: { id: c.id }, data: { at } })
}

/** 자산 할당 둘 · 반납 · 분실 신고, Sketchline 할당 셋(같은 수행자, 1분 안) — 시각은 2시간 전부터 9분 전까지 */
async function world() {
  const [kim, lee, park, choi] = await Promise.all(
    ['김지원', '이서연', '박민수', '최유나'].map((name, i) => prisma.person.create({ data: { name, email: `r${i}@recent.test` } })),
  )
  const nb = await asset('노트북')
  const ph = await asset('휴대폰')
  await runAction(admin, { id: nb.id, action: 'ASSIGN', holderId: kim!.id })
  await lastEventAt('ASSIGN', ago(120))
  await runAction(admin, { id: ph.id, action: 'ASSIGN', holderId: lee!.id })
  await lastEventAt('ASSIGN', ago(100))
  await runAction(admin, { id: nb.id, action: 'RETURN' })
  await lastEventAt('RETURN', ago(60))
  await reportLoss(admin, { assetId: ph.id, reason: '택시에 두고 내림' })
  await lastEventAt('LOST_REPORT', ago(30))

  const sw = await createSoftware(admin, { name: 'Sketchline', vendor: null, type: 'SAAS', note: null })
  const plan = await prisma.licensePlan.create({ data: { softwareId: sw.id, name: 'Professional', seatTotal: null } })
  const seats: string[] = []
  for (const [p, min] of [[kim!, 9.9], [lee!, 9.6], [park!, 9.2]] as const) {
    seats.push((await assignAccount(admin, seat(sw.id, plan.id, p.id))).id)
    await lastChangeAt('ACCOUNT_ASSIGN', ago(min))
  }
  const [nbNo, phNo] = await Promise.all([nb, ph].map((a) => prisma.asset.findUniqueOrThrow({ where: { id: a.id } }).then((x) => x.assetNo)))
  return { kim: kim!, lee: lee!, park: park!, choi: choi!, nb, ph, nbNo: nbNo!, phNo: phNo!, sw, plan, seats }
}

describe('최근 변경 — 자산 이력과 소프트웨어 할당을 섞는다', () => {
  it('시각 순 다섯 줄 — 같은 수행자의 1분 안 Sketchline 할당 셋은 "· 3명" 한 줄, 사용자 이름은 묶은 줄에 없다', async () => {
    const w = await world()
    const rows = await listRecentChanges(admin, NOW)
    expect(rows.map((r) => [r.kind, r.target, r.count, r.when])).toEqual([
      ['SEAT_ASSIGN', 'Sketchline Professional', 3, '9분 전'],
      ['LOST_REPORT', w.phNo, 1, '30분 전'],
      ['RETURN', w.nbNo, 1, '1시간 전'],
      ['ASSIGN', w.phNo, 1, '1시간 전'],
      ['ASSIGN', w.nbNo, 1, '2시간 전'],
    ])
    expect(rows.map((r) => r.user)).toEqual([undefined, '이서연', '김지원', '이서연', '김지원'])
    expect('user' in rows[0]!).toBe(false)
    expect(rows[0]!.href).toBe(`/software/${w.sw.id}`)
    expect(rows[1]!.href).toBe(`/assets/${w.ph.id}`)
    // 수행자 id 는 화면으로 보내지 않는다(dto 에 없다)
    expect(Object.keys(rows[0]!).sort()).toEqual(['count', 'href', 'id', 'kind', 'target', 'when'])
  })

  it('여섯째 건이 생기면 가장 오래된 줄이 빠진다 — 해제는 회색 줄로 따로', async () => {
    const w = await world()
    const row = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: w.seats[2]! } })
    await releaseAccount(admin, { id: row.id, version: row.version })
    await lastChangeAt('ACCOUNT_RELEASE', ago(1))
    const rows = await listRecentChanges(admin, NOW)
    expect(rows).toHaveLength(5)
    expect(rows[0]).toMatchObject({ kind: 'SEAT_RELEASE', target: 'Sketchline Professional', user: '박민수', count: 1, when: '1분 전' })
    expect(rows.at(-1)).toMatchObject({ kind: 'ASSIGN', target: w.phNo })
  })

  it('다른 수행자이거나 1분이 지나면 묶지 않는다', async () => {
    const w = await world()
    await assignAccount(asCtx('u-other', OLD_ADMIN), seat(w.sw.id, w.plan.id, w.choi.id))
    await lastChangeAt('ACCOUNT_ASSIGN', ago(9))
    const rows = await listRecentChanges(admin, NOW)
    expect(rows.slice(0, 2).map((r) => [r.kind, r.count, r.user])).toEqual([['SEAT_ASSIGN', 1, '최유나'], ['SEAT_ASSIGN', 3, undefined]])

    await prisma.changeLog.updateMany({ where: { type: 'ACCOUNT_ASSIGN', actorId: 'u-admin' }, data: { at: ago(9.5) } })
    const first = await prisma.changeLog.findFirstOrThrow({ where: { type: 'ACCOUNT_ASSIGN', actorId: 'u-admin' } })
    await prisma.changeLog.update({ where: { id: first.id }, data: { at: ago(11) } })
    const split = await listRecentChanges(admin, NOW)
    expect(split.filter((r) => r.kind === 'SEAT_ASSIGN').map((r) => r.count)).toEqual([1, 2, 1])
  })
})

describe('최근 변경 — 사용자 이름은 이력을 가진 모듈이 거른 값', () => {
  it('일반 사용자에게는 자산 · 소프트웨어 사용자 이름이 모두 숨김이다 — 줄은 그대로', async () => {
    const w = await world()
    const rows = await listRecentChanges(asUser('u-user'), NOW)
    expect(rows.map((r) => r.target)).toEqual(['Sketchline Professional', w.phNo, w.nbNo, w.phNo, w.nbNo])
    for (const r of rows) expect('user' in r).toBe(false)
  })

  it('본인 자산의 사용자 이름은 보인다(05-questions U4-3)', async () => {
    const w = await world()
    const rows = await listRecentChanges(asUser('u-kim', w.kim.id), NOW)
    expect(rows.filter((r) => r.target === w.nbNo).map((r) => r.user)).toEqual(['김지원', '김지원'])
    expect(rows.filter((r) => r.target === w.phNo).every((r) => !('user' in r))).toBe(true)
  })

  it('자산 사용자 이름만 공개하면 자산 줄에만 이름이 붙는다 — 소프트웨어 사용자는 그 모듈의 칸을 따른다', async () => {
    const w = await world()
    await prisma.changeLog.updateMany({ where: { type: 'ACCOUNT_ASSIGN' }, data: { at: ago(9) } })
    const seatRow = await prisma.softwareAccount.findUniqueOrThrow({ where: { id: w.seats[0]! } })
    await releaseAccount(admin, { id: seatRow.id, version: seatRow.version })
    await lastChangeAt('ACCOUNT_RELEASE', ago(1))
    const opened = withVisibility(asUser('u-user'), { 'asset.holder': { general: true, manager: false } })
    const rows = await listRecentChanges(opened, NOW)
    expect(rows[0]).toMatchObject({ kind: 'SEAT_RELEASE' })
    expect('user' in rows[0]!).toBe(false)
    expect(rows.find((r) => r.kind === 'LOST_REPORT')!.user).toBe('이서연')
  })
})
