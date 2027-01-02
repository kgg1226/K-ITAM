// 대시보드 카드 줄 · 이번 달 비용의 산출 근거 표 · 갱신 90일(03-decisions 13-102 · 13-103 · 13-105, 리뷰 R-49). DB 를 쓰는 테스트다.
// 테스트는 층 검사의 예외라 밑자료를 prisma 와 다른 모듈의 service 로 직접 만든다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { NotFound } from '@/core/domain/errors'
import { RENEW_SOON_DAYS, kstToday } from '@/core/domain/day'
import { panelsOf } from '@/core/slots'
import {
  adjustAccrual, countRenewals, createContract, getSoftwareCard, getSoftwareFigures, listAccruals, listRenewals,
} from '../service'
import { OLD_ADMIN, asCtx, asSuper, asUser, withVisibility } from '@/tests/ctx'
import { dashInfoCardsOf } from '../visibility'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
// 기준 그림 U3 의 날 — 연 비용 기간이 2026/11/01~2027/10/31 이다
const DAY = '2026-11-30'
const base = { vendor: null, renewDate: null, currency: 'KRW', cycle: 'ANNUAL' as const, autoRenew: false }

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function software(name: string) {
  return prisma.software.create({ data: { name, type: 'SAAS' } })
}

/** 그림 U3 의 계약 셋 + 일회성 하나(월 환산에 들지 않음) */
async function u3() {
  for (const [name, amount] of [['Pixelwave Studio', '4800000'], ['Notewell', '3360000'], ['1Password', '1036000']] as const) {
    const sw = await software(name)
    await createContract(admin, { ...base, name: `${name} 연간`, amount, startDate: '2026-11-01', endDate: '2027-10-31', softwareIds: [sw.id] })
  }
  const setup = await software('설치 지원')
  await createContract(admin, { ...base, cycle: 'ONETIME', name: '설치비', amount: '900000', startDate: '2026-11-01', endDate: '2026-11-30', softwareIds: [setup.id] })
}

describe('카드 줄의 월 환산 · 연 비용 = 소프트웨어 비용 카드(같은 읽기, 13-102)', () => {
  it('그림 U3 — 월 환산 ₩766,333 · 연 비용 ₩9,196,000 · 계약 3건(일회성 제외)', async () => {
    await u3()
    const f = await getSoftwareFigures(admin, DAY)
    const c = await getSoftwareCard(admin, DAY)
    expect(f).toEqual({ period: '2026-11', monthKrw: '766333', yearLabel: '2026/11/01~2027/10/31', yearKrw: '9196000', yearContracts: 3 })
    expect(f.monthKrw).toBe(c.totalKrw)
    expect(f.yearKrw).toBe(c.yearKrw)
  })

  it('비용 카드를 볼 수 없으면 404 — 조각도 부르지 않는다', async () => {
    const user = asUser('u-user')
    await expect(getSoftwareFigures(user, DAY)).rejects.toBeInstanceOf(NotFound)
    // 하드웨어 자산(lifecycle, 10)만 — 월간 비용(cost, 5) · 비용 카드 셋(cost, 20)은 없다
    expect(panelsOf(user, 'dashboard.cards').map((p) => p.order)).toEqual([10])
    expect(panelsOf(admin, 'dashboard.cards').map((p) => p.order)).toEqual([5, 10, 20])
  })
})

describe('이번 달 비용의 산출 근거 표 — 줄의 합 = 소프트웨어 월 환산(13-105)', () => {
  it('걸친 계약마다 한 줄, 이달 분 큰 순 — 합 문장의 수가 월 환산 카드와 같다', async () => {
    await u3()
    const c = await getSoftwareCard(admin, DAY)
    const t = c.thisMonth!
    expect(t.rows.map((r) => [r.label, r.startDay, r.endDay, r.amountKrw, r.months, r.shareKrw])).toEqual([
      ['Pixelwave Studio', '2026-11-01', '2027-10-31', '4800000', 12, '400000'],
      ['Notewell', '2026-11-01', '2027-10-31', '3360000', 12, '280000'],
      ['1Password', '2026-11-01', '2027-10-31', '1036000', 12, '86333'],
    ])
    expect(t.more).toBe(0)
    expect(t.sumKrw).toBe(c.totalKrw)
    expect(t.rows.reduce((s, r) => s + BigInt(r.shareKrw ?? 0), 0n).toString()).toBe((await getSoftwareFigures(admin, DAY)).monthKrw)
  })

  it('손 보정한 달은 보정값 — ₩0 으로 고친 계약도 걸친 계약이라 줄에 남고, 합은 그래도 월 환산과 같다', async () => {
    await u3()
    const id = (await prisma.contract.findFirstOrThrow({ where: { name: 'Notewell 연간' } })).id
    const row = (await listAccruals(admin, { contractId: id })).find((a) => a.period === '2026-11')!
    await adjustAccrual(admin, { id: row.id, amountKrw: '0', note: '이번 달 무상' })
    const c = await getSoftwareCard(admin, DAY)
    expect(c.thisMonth!.rows.map((r) => [r.label, r.shareKrw])).toEqual([
      ['Pixelwave Studio', '400000'], ['1Password', '86333'], ['Notewell', '0'],
    ])
    expect(c.thisMonth!.sumKrw).toBe('486333')
    expect(c.thisMonth!.sumKrw).toBe(c.totalKrw)
  })

  it('열 줄이 넘으면 앞 열 줄과 "외 n건" — 합은 모든 줄의 합이다', async () => {
    for (let i = 1; i <= 12; i++) {
      const sw = await software(`SW ${String(i).padStart(2, '0')}`)
      await createContract(admin, { ...base, name: `계약 ${i}`, amount: String(120_000 * i), startDate: '2026-11-01', endDate: '2027-10-31', softwareIds: [sw.id] })
    }
    const c = await getSoftwareCard(admin, DAY)
    expect(c.thisMonth!.rows).toHaveLength(10)
    expect(c.thisMonth!.rows[0]!.label).toBe('SW 12')
    expect(c.thisMonth!.more).toBe(2)
    expect(c.thisMonth!.sumKrw).toBe(c.totalKrw)
    expect(c.totalKrw).toBe(String(10_000 * (12 * 13) / 2))
  })

  it('계약 금액을 보이므로 cost.amount 도 보일 때만 — 비용 카드만 공개한 사람은 표가 없다', async () => {
    await u3()
    const cardOnly = withVisibility(asUser('u-user'), { 'cost.dashSoftware': { general: true, manager: false } })
    const c = await getSoftwareCard(cardOnly, DAY)
    expect(c.totalKrw).toBe('766333')
    expect(c.thisMonth).toBeNull()
    // 월간 비용 카드(5)는 같은 공개 설정을 따른다 — 조각이 불린다. 시트 사용 · 내년 예상 · 갱신 일정(20)은 cost 조회까지
    expect(panelsOf(cardOnly, 'dashboard.cards').map((p) => p.order)).toEqual([5, 10])
    expect((await getSoftwareFigures(cardOnly, DAY)).monthKrw).toBe('766333')
    // 갱신 카드는 계약을 읽으므로 cost 조회까지 — 공개 설정만으로는 읽지 못한다(조각이 그 카드를 그리지 않는다)
    await expect(listRenewals(cardOnly)).rejects.toBeInstanceOf(NotFound)

    const withAmount = withVisibility(asUser('u-user'), {
      'cost.dashSoftware': { general: true, manager: false }, 'cost.amount': { general: true, manager: false },
    })
    expect((await getSoftwareCard(withAmount, DAY)).thisMonth!.rows).toHaveLength(3)
  })
})

describe('갱신 임박 90일 — 기본 창이 RENEW_SOON_DAYS(13-103)', () => {
  function day(n: number): string {
    const d = new Date(`${kstToday()}T00:00:00.000Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }

  it('75일 · 89일 · 지난 것은 들고, 95일은 빠진다 — 가까운 순(지난 것이 맨 위)', async () => {
    expect(RENEW_SOON_DAYS).toBe(90)
    for (const [name, end] of [['95일', day(95)], ['75일', day(75)], ['지남', day(-3)], ['89일', day(89)]] as const) {
      const sw = await software(`${name} SW`)
      await createContract(admin, { ...base, name, amount: '1200000', startDate: day(-200), endDate: end, softwareIds: [sw.id] })
    }
    const rows = await listRenewals(admin)
    expect(rows.map((r) => [r.name, r.days])).toEqual([['지남', -3], ['75일', 75], ['89일', 89]])
    expect(await countRenewals(admin)).toBe(3)
  })
})

describe('대시보드 인포그래픽 카드 — 권한별(03-decisions 13-226 · 리뷰 R-126)', () => {
  it('최고 관리자 넷 · 비용 조회 없이 소프트웨어 비용만 공개된 사람은 월간 비용 하나 · 일반 사용자는 없음(하드웨어 자산만)', () => {
    expect(dashInfoCardsOf(admin)).toEqual(['month', 'seats', 'forecast', 'renew'])
    const open = withVisibility(asUser('u-open'), { 'cost.dashSoftware': { general: true, manager: false } })
    expect(dashInfoCardsOf(open)).toEqual(['month'])
    const user = asUser('u-user')
    expect(dashInfoCardsOf(user)).toEqual([])
    expect(panelsOf(user, 'dashboard.cards').map((p) => p.order)).toEqual([10])
  })

  it('내년 예상 비용을 숨기면 비용 조회 권한이 있어도 그 카드만 빠진다 — 최고 관리자는 그대로(리뷰 R-427)', () => {
    const hide = { 'cost.forecast': { general: false, manager: false, reader: false } }
    expect(dashInfoCardsOf(withVisibility(admin, hide))).toEqual(['month', 'seats', 'renew'])
    expect(dashInfoCardsOf(withVisibility(asSuper('u-su'), hide))).toEqual(['month', 'seats', 'forecast', 'renew'])
  })
})
