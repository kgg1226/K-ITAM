// 대시보드 비용 · 구매 정보 · 조직 비용(03-flows 13, 05-questions U7-1 ~ U7-5 · X-1, 단계 U-7). DB 를 쓰는 테스트다.
// 테스트는 층 검사의 예외라 밑자료를 prisma 와 다른 모듈의 service 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, NotFound } from '@/core/domain/errors'
import { panelsOf } from '@/core/slots'
import { registerAsset, runAction, countWipeRequired } from '@/modules/lifecycle/service'
import {
  adjustAccrual, archiveContract, createContract, getAssetPurchaseInfo, getHardwareCard, getSoftwareCard, getTargetCosts, listAccruals,
  listOrgCosts, terminateContract, updateAssetPurchase,
} from '../service'
import { ASSET_MANAGER, OLD_ADMIN, asCtx, asUser, withVisibility } from '@/tests/ctx'
import DashHardware from '../pages/dash-hardware'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const TODAY = '2026-11-24'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const sum = (xs: { amountKrw: string }[]) => xs.reduce((s, x) => s + BigInt(x.amountKrw), 0n)

async function asset(name: string, over: { eolUntil?: string | null } = {}) {
  return registerAsset(admin, {
    name, serial: null, classId: null, attrs: {},
    model: null, osProduct: null, osRelease: null, osEdition: null,
    warrantyUntil: null, eolUntil: over.eolUntil ?? null,
  })
}

/** 조직 둘(제품 › 개발팀, 사업) · 사람 일곱(퇴사 하나) · 소프트웨어 둘 · 계약 넷 · 자산 일곱. */
async function world() {
  const prod = await prisma.org.create({ data: { name: '제품' } })
  const dev = await prisma.org.create({ data: { name: '개발팀', parentId: prod.id } })
  const biz = await prisma.org.create({ data: { name: '사업' } })
  const eng = await prisma.jobRole.create({ data: { name: '개발자' } })
  const person = (n: number, orgId: string, status: 'ACTIVE' | 'LEFT' = 'ACTIVE') =>
    prisma.person.create({ data: { name: `사람${n}`, email: `p${n}@dash.test`, orgId, jobRoleId: orgId === dev.id ? eng.id : null, status } })
  const [p1, p2, p3, p4, p5, p6, p7] = await Promise.all([
    person(1, dev.id), person(2, dev.id), person(3, dev.id), person(4, dev.id), person(5, biz.id), person(6, biz.id, 'LEFT'), person(7, biz.id),
  ])

  // Talkbase — 상한 5석 플랜에 넷(퇴사자 하나 포함), 소프트웨어 전체 연간 계약 120만원(자동 갱신)
  const talkbase = await prisma.software.create({ data: { name: 'Talkbase', type: 'SAAS' } })
  const pro = await prisma.licensePlan.create({ data: { softwareId: talkbase.id, name: 'Pro', seatTotal: 5 } })
  // Skyvault — 상한 없는 플랜(사용량 기준), 좌석 소비 계정 하나
  const skyvault = await prisma.software.create({ data: { name: 'Skyvault', type: 'SAAS' } })
  const usage = await prisma.licensePlan.create({ data: { softwareId: skyvault.id, name: '사용량', seatTotal: null } })
  for (const [sw, plan, p] of [[talkbase, pro, p1], [talkbase, pro, p2], [talkbase, pro, p3], [talkbase, pro, p6], [skyvault, usage, p4]] as const) {
    await prisma.softwareAccount.create({ data: { softwareId: sw.id, planId: plan.id, personId: p.id, consumesSeat: true } })
  }

  const a = {
    leased: await asset('임대 노트북'),
    buy1: await asset('구매 1'), buy2: await asset('구매 2'), buy3: await asset('구매 3'),
    manual: await asset('개별 입력', { eolUntil: '2027-05-31' }),
    none: await asset('구매가 없음'),
    old: await asset('내용연수 지남', { eolUntil: '2026-03-31' }),
  }
  await prisma.asset.update({ where: { id: a.buy1.id }, data: { purchasePrice: 777n, holderId: p1.id } })
  // 교체 예정은 사용 중 · 수리 중 자산만 센다(13-210) — 내용연수가 있는 두 대를 사용 중 · 수리 중으로
  await prisma.asset.update({ where: { id: a.manual.id }, data: { purchasePrice: 500_000n, holderId: p5.id, opStatus: 'IN_USE' } })
  await prisma.asset.update({ where: { id: a.old.id }, data: { purchasePrice: 100_000n, opStatus: 'REPAIR' } })
  await prisma.asset.update({ where: { id: a.none.id }, data: { holderId: p6.id } })

  const base = { vendor: null, renewDate: null, currency: 'KRW' }
  await createContract(admin, {
    ...base, name: 'Talkbase 연간', cycle: 'ANNUAL', amount: '1200000', startDate: '2026-01-01', endDate: '2026-12-31',
    autoRenew: true, softwareIds: [talkbase.id],
  })
  await createContract(admin, {
    ...base, name: 'Skyvault', cycle: 'MONTHLY', amount: '693', currency: 'USD', fxAuto: false, fxRate: '1385', fxSource: '테스트',
    startDate: '2026-11-01', endDate: '2027-10-31', autoRenew: false, softwareIds: [skyvault.id],
  })
  // 소프트웨어와 자산을 함께 덮는 이번 달만의 월간 계약 — 둘로 똑같이 나뉜다(U7-3 (가))
  await createContract(admin, {
    ...base, name: '묶음', cycle: 'MONTHLY', amount: '100000', startDate: '2026-11-01', endDate: '2026-11-30',
    autoRenew: false, softwareIds: [talkbase.id], assetIds: [a.leased.id],
  })
  // 세 대를 덮는 일회성 구매 계약 — 3,000,001원, 나머지 1원은 첫 대상에
  await createContract(admin, {
    ...base, name: '노트북 3대', cycle: 'ONETIME', amount: '3000001', startDate: '2026-02-03', endDate: '2029-02-02',
    autoRenew: false, assetIds: [a.buy1.id, a.buy2.id, a.buy3.id],
  })
  await prisma.fxRate.create({ data: { date: new Date('2026-11-23T00:00:00.000Z'), currency: 'USD', rate: '1385' as never, source: '한국수출입은행 매매기준율' } })
  return { prod, dev, biz, people: { p1, p2, p3, p4, p5, p6, p7 }, a }
}

// 두 카드는 2026-12-04 대시보드에서 비용·계약 화면의 "비교" 탭으로 옮겼다(03-decisions 13-186, 리뷰 R-98) — 셈 · 이 테스트는 그대로다
describe('비교 탭 · 소프트웨어 비용 카드 — 사람 몫 + 미사용 + 공통 계약 = 월 환산(네 보기의 합 = 카드 합계)', () => {
  it('합계 · 지난달 대비 · 연 비용(자동 갱신을 기본 월액으로 이어 붙임) · 미사용 시트 · 외화', async () => {
    await world()
    const c = await getSoftwareCard(admin, TODAY)
    // Talkbase 100,000 + 묶음의 절반 50,000 + Skyvault $693 × 1,385 = 959,805
    expect(c.totalKrw).toBe('1109805')
    // 지난달은 Talkbase 연간 100,000 뿐
    expect(c.diffKrw).toBe('1009805')
    // 26.11 ~ 27.10 — Talkbase 11 · 12월 200,000 + 27.01 ~ 27.10 이어 붙임 1,000,000 + 묶음 50,000 + Skyvault 12달
    expect(c.yearLabel).toBe('2026/11/01~2027/10/31')
    expect(c.yearKrw).toBe(String(200_000 + 1_000_000 + 50_000 + 959_805 * 12))
    // Talkbase 150,000 ÷ 5석 = 30,000 — 빈 1석
    expect(c.unusedKrw).toBe('30000')
    expect(c.unusedSeats).toBe(1)
    expect(c.fx).toEqual([{ currency: 'USD', date: '2026-11-23', rate: '1385' }])

    const sw = c.tabs.find((t) => t.key === 'software')!
    expect(sum(sw.lines)).toBe(1_109_805n)
    expect(sw.lines.find((l) => l.label === 'Skyvault')!.note).toBe('사용량 기준 · $693.00')
    // 시트는 글자가 아니라 따로 싣는다(13-193 ①) — 화면이 "사용 4시트" · "미사용 1시트" 를 그리고 상한 숫자는 적지 않는다
    const talkbase = sw.lines.find((l) => l.label === 'Talkbase')!
    expect(talkbase.note).toBeNull()
    expect(talkbase.seat).toEqual({ used: 4, total: 5, over: 0, idle: 1 })
    expect(talkbase.warn).toBe(false)
    // 사용량 기준 줄에는 시트가 없다
    expect(sw.lines.find((l) => l.label === 'Skyvault')!.seat).toBeUndefined()
  })

  it('팀별 — 직속 조직 · 퇴사자 (회수 대기) · 미사용 시트 · 공통 계약 줄의 합이 카드 합계와 원 단위까지 같다', async () => {
    await world()
    const c = await getSoftwareCard(admin, TODAY)
    const team = c.tabs.find((t) => t.key === 'team')!
    // 팀별은 표다(13-204, 리뷰 R-114) — 모든 팀은 `teams`, `lines` 는 끝의 회색 줄만. 둘의 합이 카드 합계
    expect(sum(team.teams!) + sum(team.lines)).toBe(BigInt(c.totalKrw))
    // 개발팀 세 사람 × 30,000 — 1인당의 분모는 그 조직의 재직 인원(넷), 팀별 1인당 화면과 같은 셈
    expect(team.teams!.find((t) => t.label === '개발팀')).toMatchObject({ amountKrw: '90000', people: 4, perHeadKrw: '22500' })
    expect(team.teams!.some((t) => t.label === '사업')).toBe(false) // 몫이 없는 조직은 줄이 없다
    const by = new Map(team.lines.map((l) => [l.label, l]))
    expect(team.lines.map((l) => l.label)).toEqual(['퇴사자 (회수 대기)', '미사용 시트', '공통 계약'])
    expect(by.get('퇴사자 (회수 대기)')).toMatchObject({ amountKrw: '30000', note: '1명' })
    expect(by.get('미사용 시트')).toMatchObject({ amountKrw: '30000', note: '1시트' })
    expect(by.get('공통 계약')).toMatchObject({ amountKrw: '959805', note: '특정 사람에게 할당되지 않는 비용 (Skyvault 등)' })
    const job = c.tabs.find((t) => t.key === 'job')!
    expect(sum(job.lines)).toBe(BigInt(c.totalKrw))
  })

  it('사용자별 — 금액 순위와 1인당 평균(공통 계약 제외), 퇴사자는 "(퇴사)"', async () => {
    await world()
    const c = await getSoftwareCard(admin, TODAY)
    expect(c.users!.averageKrw).toBe('30000')
    expect(c.users!.people).toHaveLength(4)
    expect(c.users!.people.map((p) => p.name)).toContain('사람6 (퇴사)')
    expect(c.users!.people[0]!.note).toMatch(/· 계정 1개$/)
  })
})

describe('공개 범위 — 비용 조회 권한도 카드 공개도 없으면 조각을 부르지 않는다(X-1)', () => {
  it('일반 사용자에게 대시보드 비용 조각이 없고, 카드를 직접 불러도 없는 것처럼 404 다', async () => {
    const user = asUser('u-user')
    expect(panelsOf(user, 'dashboard.main')).toHaveLength(0)
    await expect(getSoftwareCard(user, TODAY)).rejects.toBeInstanceOf(NotFound)
    await expect(getHardwareCard(user, TODAY)).rejects.toBeInstanceOf(NotFound)
    expect(panelsOf(user, 'org.summary')).toHaveLength(0)
  })

  it('소프트웨어 카드만 공개하면 월간 비용 카드(5)만 불리고 — 나머지 비용 카드(20)는 cost 조회 권한까지 — 사람 · 직무 탭은 그 정보도 보일 때만 담는다', async () => {
    await world()
    const opened = withVisibility(asUser('u-user'), { 'cost.dashSoftware': { general: true, manager: false } })
    expect(panelsOf(opened, 'dashboard.cards').map((p) => p.order)).toEqual([5, 10])
    expect(panelsOf(admin, 'dashboard.cards').map((p) => p.order)).toEqual([5, 10, 20])
    expect(panelsOf(admin, 'dashboard.main')).toHaveLength(0)
    const c = await getSoftwareCard(opened, TODAY)
    expect(c.totalKrw).toBe('1109805')
    expect(c.tabs.map((t) => t.key)).toEqual(['software', 'team'])
    expect(c.users).toBeNull()
    await expect(getHardwareCard(opened, TODAY)).rejects.toBeInstanceOf(NotFound)
  })
})

describe('비교 탭 · 하드웨어 비용 카드 — 계약 연동이 개별 구매가를 이긴다(7-3)', () => {
  it('보유 합계 · 구매가 없음(임대 대상 제외) · 임대비 · 교체 예상가(지남 포함)', async () => {
    await world()
    const c = await getHardwareCard(admin, TODAY)
    expect(c.heldCount).toBe(7)
    // 계약 3,000,001(구매 1 의 개별 777 은 세지 않음) + 개별 500,000 + 100,000
    expect(c.heldKrw).toBe('3600001')
    expect(c.noPriceCount).toBe(1)
    expect(c.leaseKrw).toBe('50000')
    expect(c.replacement).toEqual({ label: '2026/11/01~2027/10/31', count: 2, amountKrw: '600000', overdue: 1 })
    const team = c.tabs.find((t) => t.key === 'team')!
    expect(sum(team.lines)).toBe(3_600_001n)
    expect(team.lines.map((l) => l.label)).toEqual(expect.arrayContaining(['재고', '퇴사자 (회수 대기)']))
  })

  it('구매가가 있는 자산이 하나도 없으면 원 그래프 대신 적는 길을 보인다(13-152 ③, 리뷰 R-63 사)', async () => {
    await asset('노트북 A')
    await asset('노트북 B')
    const c = await getHardwareCard(admin, TODAY)
    expect(c.pricedCount).toBe(0)
    expect(c.noPriceCount).toBe(2)
    const card = await DashHardware({ ctx: admin, locale: 'ko' })
    expect(card.props.tabs).toEqual([])
    expect(card.props.extra.props.children).toBe("구매가가 입력된 자산이 없습니다. 자산 상세의 '구매 정보' 에 입력하거나 일회성 구매 계약에 연결하십시오.")
    // 구매가가 하나라도 있으면 원 그래프(탭)가 돌아온다
    await world()
    const priced = await DashHardware({ ctx: admin, locale: 'ko' })
    expect(priced.props.tabs.length).toBeGreaterThan(0)
    expect(priced.props.extra).toBeUndefined()
  })

  it('하드웨어 카드만 공개하고 교체 예상가는 숨기면 그 줄이 없다 — 대시보드에는 하드웨어 조각이 없다(비교 탭으로 옮김)', async () => {
    await world()
    const opened = withVisibility(asUser('u-user'), { 'cost.dashHardware': { general: true, manager: false } })
    expect(panelsOf(opened, 'dashboard.main')).toHaveLength(0)
    expect((await getHardwareCard(opened, TODAY)).replacement).toBeNull()
  })
})

describe('구매 정보 — 계약 연동 · 개별 입력과 쓰기(02-data-model asset.purchasePrice)', () => {
  it('계약 연동이면 나눈 몫과 대수를 보이고 개별 값은 보내지 않는다 — 개별만 있으면 개별, 없으면 없음', async () => {
    const w = await world()
    const linked = (await getAssetPurchaseInfo(admin, w.a.buy1.id))!
    expect(linked.source).toBe('CONTRACT')
    expect(['1000001', '1000000']).toContain(linked.amountKrw)
    expect(linked).toMatchObject({ day: '2026-02-03', manual: null, canEdit: false })
    expect(linked.contracts).toEqual([expect.objectContaining({ name: '노트북 3대', assets: 3 })])
    expect(await getAssetPurchaseInfo(admin, w.a.manual.id)).toMatchObject({ source: 'MANUAL', amountKrw: '500000', canEdit: true })
    expect(await getAssetPurchaseInfo(admin, w.a.none.id)).toMatchObject({ source: 'NONE', amountKrw: null })
    // 구매가가 숨김인 사람에게는 조각이 아무것도 그리지 않는다
    expect(await getAssetPurchaseInfo(asUser('u-user'), w.a.manual.id)).toBeNull()
  })

  it('개별 구매가를 쓰면 값과 이력(FIELD_CHANGE — 전 · 후에 자산 전체)이 함께 남는다', async () => {
    const w = await world()
    const before = await prisma.asset.findUniqueOrThrow({ where: { id: w.a.none.id } })
    await updateAssetPurchase(admin, { assetId: w.a.none.id, version: before.version, purchasePrice: '1234000', purchasedAt: '2026-03-01' })
    const after = await prisma.asset.findUniqueOrThrow({ where: { id: w.a.none.id } })
    expect(after.purchasePrice).toBe(1_234_000n)
    expect(after.version).toBe(before.version + 1)
    const ev = await prisma.assetEvent.findFirstOrThrow({ where: { assetId: w.a.none.id, type: 'FIELD_CHANGE' } })
    expect(ev.after).toMatchObject({ assetNo: before.assetNo, purchasePrice: '1234000', purchasedAt: '2026-03-01' })
    expect(ev.before).toMatchObject({ assetNo: before.assetNo, purchasePrice: null })
    expect(ev.actorId).toBe('u-admin')
  })

  it('계약 연동 자산 · 비용 수정 권한 없음 · 숨김 · 낡은 version 은 막는다', async () => {
    const w = await world()
    const v = (id: string) => prisma.asset.findUniqueOrThrow({ where: { id } }).then((a) => a.version)
    await expect(updateAssetPurchase(admin, { assetId: w.a.buy2.id, version: await v(w.a.buy2.id), purchasePrice: '1', purchasedAt: null }))
      .rejects.toBeInstanceOf(Conflict)
    await expect(updateAssetPurchase(asCtx('u-am', ASSET_MANAGER), { assetId: w.a.none.id, version: await v(w.a.none.id), purchasePrice: '1', purchasedAt: null }))
      .rejects.toBeInstanceOf(Forbidden)
    await expect(updateAssetPurchase(asUser('u-user'), { assetId: w.a.none.id, version: await v(w.a.none.id), purchasePrice: '1', purchasedAt: null }))
      .rejects.toBeInstanceOf(NotFound)
    await expect(updateAssetPurchase(admin, { assetId: w.a.none.id, version: (await v(w.a.none.id)) - 1, purchasePrice: '1', purchasedAt: null }))
      .rejects.toBeInstanceOf(Conflict)
    expect(await prisma.assetEvent.count({ where: { assetId: w.a.none.id, type: 'FIELD_CHANGE' } })).toBe(0)
  })
})

describe('소프트웨어 현황 열 — 여러 대상을 덮는 계약을 두 번 세지 않는다(U7-3)', () => {
  it('두 소프트웨어를 덮는 월 200,000원 계약은 각각 100,000원이다', async () => {
    const a = await prisma.software.create({ data: { name: 'A', type: 'SAAS' } })
    const b = await prisma.software.create({ data: { name: 'B', type: 'SAAS' } })
    await createContract(admin, {
      name: '둘', vendor: null, cycle: 'MONTHLY', amount: '200000', currency: 'KRW', renewDate: null, autoRenew: false,
      startDate: '2026-11-01', endDate: '2026-11-30', softwareIds: [a.id, b.id],
    })
    const got = await getTargetCosts(admin, [a.id, b.id], '2026-11')
    expect(got.get(a.id)!.monthlyKrw).toBe('100000')
    expect(got.get(b.id)!.monthlyKrw).toBe('100000')
  })
})

describe('조직 화면 — 하위 조직을 포함한 재직 인원의 사람 몫(U7-1 (ㄱ))', () => {
  it('제품은 개발팀을 포함하고, 퇴사자는 재직 인원에도 금액에도 없다', async () => {
    const w = await world()
    const rows = new Map((await listOrgCosts(admin, TODAY)).map((r) => [r.id, r]))
    expect(rows.get(w.prod.id)).toMatchObject({ depth: 0, people: 4, amountKrw: '90000' })
    expect(rows.get(w.dev.id)).toMatchObject({ depth: 1, people: 4, amountKrw: '90000' })
    expect(rows.get(w.biz.id)).toMatchObject({ people: 2, amountKrw: '0' })
  })
})

describe('오늘 할 일 — 초기화 필요(반납 뒤 48시간)', () => {
  it('반납한 지 48시간이 넘으면 "넘음" 에 든다', async () => {
    const p = await prisma.person.create({ data: { name: '반납자', email: 'ret@dash.test' } })
    const a = await asset('반납할 노트북')
    await runAction(admin, { id: a.id, action: 'ASSIGN', holderId: p.id })
    await runAction(admin, { id: a.id, action: 'RETURN' })
    expect(await countWipeRequired(admin)).toEqual({ total: 1, overdue: 0 })
    expect(await countWipeRequired(admin, new Date(Date.now() + 49 * 3600_000))).toEqual({ total: 1, overdue: 1 })
  })
})

describe('단가 플랜은 단가로 센다 — 월 단가 × 셀 시트(03-decisions 13-74 · 13-121, 리뷰 R-38 — 예전 9-3 "단가는 참고값" 을 바꿈)', () => {
  it('단가만 있고 계약이 없는 소프트웨어 — 상한 3 · 1명이면 3시트 × ₩420,000. 대시보드 · 소프트웨어 현황 · 조직이 같은 숫자', async () => {
    const org = await prisma.org.create({ data: { name: '단가 팀' } })
    const p = await prisma.person.create({ data: { name: '단가 사람', email: 'price@dash.test', orgId: org.id } })
    const sw = await prisma.software.create({ data: { name: '단가만', type: 'SAAS' } })
    const plan = await prisma.licensePlan.create({
      data: { softwareId: sw.id, name: 'Pro', seatTotal: 3, unitPrice: '420000', unitPriceMonths: 1, currency: 'KRW' },
    })
    await prisma.softwareAccount.create({ data: { softwareId: sw.id, planId: plan.id, personId: p.id, consumesSeat: true } })

    const c = await getSoftwareCard(admin, TODAY)
    // 셀 좌석 = max(상한 3, 사용 1) = 3 — 이번 달은 지금 값(03-flows 13 "어느 달의 좌석 · 단가")
    expect(c.totalKrw).toBe('1260000')
    // 사람 몫 = 1석 비용(월 단가) × 1석, 빈 두 석은 미사용 좌석(03-flows 13 "나누기")
    expect(c.unusedKrw).toBe('840000')
    expect(c.unusedSeats).toBe(2)
    expect(sum(c.tabs.find((t) => t.key === 'software')!.lines)).toBe(1260000n)
    expect((await getTargetCosts(admin, [sw.id], '2026-11', TODAY)).get(sw.id)?.monthlyKrw).toBe('1260000')
    expect((await listOrgCosts(admin, TODAY)).find((r) => r.id === org.id)).toMatchObject({ amountKrw: '420000' })
    // 연 비용 — 앞으로의 달도 지금 좌석 · 단가로(예상) — 12달 × 1,260,000
    expect(c.yearKrw).toBe((1260000n * 12n).toString())
  })
})

describe('R-41 — 이번 달에 걸친 계약(이번 달에 행이 있는 계약)이 있으면 연 비용 > 0 일 때 월 환산 > 0(03-decisions 13-58 · 13-77 · 13-78)', () => {
  // 운영자 화면 점검(2026-11-30)의 날 — 연 비용 기간이 2026/11/01~2027/10/31 이다
  const DAY = '2026-11-30'
  const base = { vendor: null, renewDate: null, currency: 'KRW', cycle: 'ANNUAL' as const, autoRenew: false }

  it('기준 그림 U3 의 계약 셋(2026/11/01~2027/10/31) — 월 환산 ₩766,333 · 연 비용 ₩9,196,000, 소프트웨어별 셋 줄', async () => {
    for (const [name, amount] of [['Pixelwave Studio', '4800000'], ['Notewell', '3360000'], ['1Password', '1036000']] as const) {
      const sw = await prisma.software.create({ data: { name, type: 'SAAS' } })
      await createContract(admin, { ...base, name: `${name} 연간`, amount, startDate: '2026-11-01', endDate: '2027-10-31', softwareIds: [sw.id] })
    }
    const c = await getSoftwareCard(admin, DAY)
    expect(c.yearLabel).toBe('2026/11/01~2027/10/31')
    expect(c.yearKrw).toBe('9196000')
    // 400,000 + 280,000 + 86,333(1,036,000 ÷ 12 내림 — 나머지 4원은 마지막 달 2027/10)
    expect(c.totalKrw).toBe('766333')
    expect(c.diffKrw).toBe('766333')
    const sw = c.tabs.find((t) => t.key === 'software')!
    // "이번 달 비용이 없습니다" 가 아니라 계약마다 이달 몫이 보인다
    expect(sw.lines.map((l) => [l.label, l.amountKrw])).toEqual([
      ['Pixelwave Studio', '400000'], ['Notewell', '280000'], ['1Password', '86333'],
    ])
    expect(c.nextStartDay).toBeNull()
  })

  // 05-questions §25 의 실측 — 이번 달(11월)에 월 환산 행이 있는 계약(13-78)은 아래 요인을 바꿔도 ₩0 이 되지 않는다.
  const cases: { what: string; input: Record<string, unknown>; after?: 'archive' | 'terminate'; month: string; year: string }[] = [
    { what: '원화 · 연간', input: { amount: '1200000' }, month: '100000', year: '1200000' },
    { what: '달러 · 수기 환율', input: { amount: '1000', currency: 'USD', fxAuto: false, fxRate: '1400', fxSource: '테스트' }, month: '116666', year: '1400000' },
    { what: '월간', input: { cycle: 'MONTHLY', amount: '100000' }, month: '100000', year: '1200000' },
    { what: '자동 갱신', input: { amount: '1200000', autoRenew: true }, month: '100000', year: '1200000' },
    { what: '보관 — 비용 숫자는 그대로', input: { amount: '1200000' }, after: 'archive', month: '100000', year: '1200000' },
    { what: '해지 — 해지 달까지는 받는다', input: { amount: '1200000' }, after: 'terminate', month: '100000', year: '100000' },
    { what: '시작일이 지난달 중간(2026/10/15~2027/10/14)', input: { amount: '1200000', startDate: '2026-10-15', endDate: '2027-10-14' }, month: '100000', year: '1100000' },
    // 시작 달부터 12달(2026/11 ~ 2027/10)이 연 비용 기간과 같다(13-1)
    { what: '시작일이 이번 달 마지막 날(2026/11/30~2027/11/29)', input: { amount: '1200000', startDate: '2026-11-30', endDate: '2027-11-29' }, month: '100000', year: '1200000' },
  ]
  it.each(cases)('이번 달에 행이 있는 계약: $what — 월 환산 $month · 연 비용 $year', async ({ input, after, month, year }) => {
    const sw = await prisma.software.create({ data: { name: '요인', type: 'SAAS' } })
    const { id } = await createContract(admin, {
      ...base, name: '요인 계약', amount: '0', startDate: '2026-11-01', endDate: '2027-10-31', softwareIds: [sw.id], ...input,
    } as Parameters<typeof createContract>[1])
    const { version } = await prisma.contract.findUniqueOrThrow({ where: { id } })
    if (after === 'archive') await archiveContract(admin, { id, version, archived: true })
    if (after === 'terminate') await terminateContract(admin, { id, version, on: '2026-11-20' })
    const c = await getSoftwareCard(admin, DAY)
    expect(c.yearKrw).toBe(year)
    expect(c.totalKrw).toBe(month)
    expect(BigInt(c.yearKrw) > 0n && c.totalKrw === '0').toBe(false)
    expect(c.nextStartDay).toBeNull()
  })

  it('(ㄱ) 다음 달(2026/12/01)에 시작하는 계약만 있으면 월 ₩0 · 연 > 0 이 맞고, 가장 이른 시작일을 싣는다(13-77) — 검증 환경의 자료', async () => {
    const sw = await prisma.software.create({ data: { name: '다음 달 시작', type: 'SAAS' } })
    await createContract(admin, { ...base, name: '12월 시작 연간', amount: '10868000', startDate: '2026-12-01', endDate: '2027-12-01', months: 12, softwareIds: [sw.id] })
    const c = await getSoftwareCard(admin, DAY)
    expect(c.totalKrw).toBe('0')
    expect(c.diffKrw).toBe('0')
    // 2026/12 ~ 2027/10 의 11달 × ₩905,666(₩10,868,000 ÷ 12 내림)
    expect(c.yearKrw).toBe(String(905_666 * 11))
    expect(c.nextStartDay).toBe('2026-12-01')
    expect(c.tabs.find((t) => t.key === 'software')!.lines).toEqual([])
  })

  it('(ㄴ) 이번 달 행을 손 보정으로 ₩0 으로 고친 계약은 월 ₩0 이어도 틀린 것이 아니다 — 걸친 계약이라 시작일을 싣지 않는다', async () => {
    const sw = await prisma.software.create({ data: { name: '손 보정', type: 'SAAS' } })
    const { id } = await createContract(admin, { ...base, name: '보정 계약', amount: '1200000', startDate: '2026-11-01', endDate: '2027-10-31', softwareIds: [sw.id] })
    const row = (await listAccruals(admin, { contractId: id })).find((a) => a.period === '2026-11')!
    await adjustAccrual(admin, { id: row.id, amountKrw: '0', note: '이번 달 무상' })
    // 다음 달에 시작하는 계약이 함께 있어도 — 걸친 계약(손 보정 ₩0)이 있으므로 "이번 달에 걸친 계약이 없습니다" 가 아니다
    const next = await prisma.software.create({ data: { name: '함께 있는 다음 달 시작', type: 'SAAS' } })
    await createContract(admin, { ...base, name: '12월 시작', amount: '1200000', startDate: '2026-12-01', endDate: '2027-11-30', softwareIds: [next.id] })
    const c = await getSoftwareCard(admin, DAY)
    expect(c.totalKrw).toBe('0')
    expect(c.yearKrw).toBe(String(1_100_000 + 1_100_000))
    expect(c.nextStartDay).toBeNull()
  })
})
