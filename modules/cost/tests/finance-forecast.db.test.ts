// 내년 소프트웨어 라이선스 예상 비용(01-structure R-101 완료 조건 · 03-decisions 13-189 · 03-flows 13 표 "내년 예상 비용") · 소비자물가 수집 ·
// 소프트웨어의 관리자 값. DB 를 쓰는 테스트다. 테스트는 층 검사의 예외라 밑자료를 prisma 와 다른 모듈의 service 로 직접 만든다. 이름은 지어낸 것이다.
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, Invalid, NotFound } from '@/core/domain/errors'
import { kstToday } from '@/core/domain/day'
import { log } from '@/core/infra/log'
import { updateSoftware } from '@/modules/account/service'
import { createContract, findSoftwareRaise, getForecastFinance, findSoftwareRaiseSummary, findSoftwareSummaryCost, runCpiCollect, updateSoftwareRaise } from '../service'
import { ASSET_MANAGER, OLD_ADMIN, asCtx, asSuper, asUser, withVisibility } from '@/tests/ctx'

const admin: Ctx = asCtx('u-forecast', OLD_ADMIN)
const base = { vendor: null, renewDate: null, currency: 'KRW', autoRenew: false }
const TODAY = kstToday()

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

function day(n: number): string {
  const d = new Date(`${TODAY}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

async function software(name: string) {
  return prisma.software.create({ data: { name, type: 'SAAS' } })
}

/** 이번 달을 덮는 12개월 연간 계약 — 달마다 금액 ÷ 12, 올해 금액 = 계약 금액 */
async function annual(swId: string, name: string, amount: number, previousId?: string) {
  return createContract(admin, {
    ...base, cycle: 'ANNUAL', name, amount: String(amount), startDate: day(-20), endDate: day(340), months: 12, softwareIds: [swId],
    ...(previousId ? { previousId } : {}),
  } as Parameters<typeof createContract>[1])
}

/** 이번 달 밖의 지난 계약 — 갱신 사슬의 앞 고리 */
async function past(swId: string, name: string, amount: number) {
  return createContract(admin, {
    ...base, cycle: 'ANNUAL', name, amount: String(amount), startDate: day(-400), endDate: day(-40), months: 12, softwareIds: [swId],
  } as Parameters<typeof createContract>[1])
}

describe('권한 — cost 조회와 cost.dashSoftware 가 없으면 404', () => {
  it('공개 설정만 연 일반 사용자 · 아무것도 없는 사용자는 404', async () => {
    const opened = withVisibility(asUser('u-user'), {
      'cost.dashSoftware': { general: true, manager: false }, 'cost.amount': { general: true, manager: false },
    })
    for (const ctx of [opened, asUser('u-user')]) {
      await expect(getForecastFinance(ctx)).rejects.toBeInstanceOf(NotFound)
    }
    await expect(findSoftwareRaise(asUser('u-user'), (await software('가 도구')).id)).rejects.toBeInstanceOf(NotFound)
  })
})

describe('내년 예상 — 순서마다 한 경우씩, 개요 줄과 같은 셈', () => {
  it('관리자 값 · 이 소프트웨어 갱신 기록 · 소비자물가 · 합계 = 개요 줄', async () => {
    const chain = await software('가 메신저')
    const manual = await software('나 백신')
    const cpi = await software('다 저장소')
    const prev = await past(chain.id, '메신저 앞 계약', 2_400_000)
    await annual(chain.id, '메신저 연간', 2_688_000, prev.id)
    // 관리자 값이 있으면 갱신 기록이 있어도 관리자 값
    const mp = await past(manual.id, '백신 앞 계약', 1_000_000)
    await annual(manual.id, '백신 연간', 2_400_000, mp.id)
    await updateSoftware(admin, { id: manual.id, version: 0, expectedRaisePct: '5' })
    await annual(cpi.id, '저장소 연간', 2_400_000)
    await prisma.cpiRate.createMany({ data: [
      { period: '2026-09', rate: '2.0' as never, source: 'ecos' },
      { period: '2026-10', rate: '3.1' as never, source: 'ecos' },
    ] })

    const d = await getForecastFinance(admin)
    expect(d.year).toBe(Number(TODAY.slice(0, 4)) + 1)
    expect(d.cpi).toEqual({ period: '2026-10', rate: 3.1 })
    expect(d.rows.map((r) => [r.name, r.thisYearKrw, r.pct, r.source, r.nextYearKrw])).toEqual([
      ['가 메신저', '2688000', 12, 'CHAIN', '3010560'],
      ['나 백신', '2400000', 5, 'ADMIN', '2520000'],
      ['다 저장소', '2400000', 3.1, 'CPI', '2474400'],
    ])
    // 줄을 누르면 가장 최근 계약의 연도별 비용
    expect(d.rows[0]!.contractId).toBe((await prisma.contract.findFirst({ where: { name: '메신저 연간' } }))!.id)
    expect(d.thisYearKrw).toBe(String(2_688_000 + 2_400_000 * 2))
    expect(d.nextYearKrw).toBe(String(3_010_560 + 2_520_000 + 2_474_400))

  })

  it('갱신 기록이 없으면 회사 평균(갱신 기록 3건 이상) — 둘이면 건너뛰어 소비자물가, 그것도 없으면 0% 와 "없음"', async () => {
    const lone = await software('라 화상회의')
    await annual(lone.id, '화상회의 연간', 1_800_000)
    // 다른 소프트웨어의 갱신 기록 둘 — 회사 평균을 쓰기에 모자란다
    for (const [name, a, b] of [['마 일정', 1_000_000, 1_050_000], ['바 문서', 1_000_000, 1_100_000]] as const) {
      const sw = await software(name)
      const p = await past(sw.id, `${name} 앞`, a)
      await annual(sw.id, `${name} 연간`, b, p.id)
    }
    expect((await getForecastFinance(admin)).rows.find((r) => r.name === '라 화상회의')).toMatchObject({ pct: 0, source: 'NONE', nextYearKrw: '1800000' })

    // 셋째 갱신 기록 — 평균 (5 + 10 + 7.5) / 3 = 7.5
    const third = await software('사 설계')
    const p = await past(third.id, '설계 앞', 1_000_000)
    await annual(third.id, '설계 연간', 1_075_000, p.id)
    expect((await getForecastFinance(admin)).rows.find((r) => r.name === '라 화상회의')).toMatchObject({ pct: 7.5, source: 'COMPANY', nextYearKrw: '1935000' })
  })

  it('수정 칸의 자동 값은 관리자 값을 비웠을 때의 값', async () => {
    const sw = await software('아 협업')
    const prev = await past(sw.id, '협업 앞', 3_000_000)
    await annual(sw.id, '협업 연간', 3_270_000, prev.id)
    await updateSoftware(admin, { id: sw.id, version: 0, expectedRaisePct: '-2.5' })
    expect(await findSoftwareRaise(admin, sw.id)).toEqual({ admin: -2.5, auto: { pct: 9, source: 'CHAIN' }, editable: true, summaryInput: false })
  })
})

describe('관리자 값 쓰기 — 범위 · 권한 · 변경 이력', () => {
  it('범위 밖 · 소수 둘째 자리는 막고, 비우면 자동(null). 바꾸면 change_log 에 남는다', async () => {
    const sw = await software('자 메모')
    await expect(updateSoftware(admin, { id: sw.id, version: 0, expectedRaisePct: '100.5' })).rejects.toBeInstanceOf(Invalid)
    await expect(updateSoftware(admin, { id: sw.id, version: 0, expectedRaisePct: '3.14' })).rejects.toBeInstanceOf(Invalid)
    await updateSoftware(admin, { id: sw.id, version: 0, expectedRaisePct: '3.5' })
    expect((await prisma.software.findUniqueOrThrow({ where: { id: sw.id } })).expectedRaisePct?.toString()).toBe('3.5')
    await updateSoftware(admin, { id: sw.id, version: 1, expectedRaisePct: null })
    expect((await prisma.software.findUniqueOrThrow({ where: { id: sw.id } })).expectedRaisePct).toBeNull()
    const logs = await prisma.changeLog.findMany({ where: { entityId: sw.id, type: 'SW_UPDATE' }, orderBy: { at: 'asc' } })
    expect(logs).toHaveLength(2)
    expect((logs[0]!.after as { expectedRaisePct: string }).expectedRaisePct).toBe('3.5')
  })

  it('비용 조회 권한이 없으면 이 칸은 받지 않는다(다른 칸은 그대로 고칠 수 있다)', async () => {
    const sw = await software('차 사전')
    const swOnly = asCtx('u-sw', { software: 3 })
    await expect(updateSoftware(swOnly, { id: sw.id, version: 0, expectedRaisePct: '5' })).rejects.toBeInstanceOf(Forbidden)
    await updateSoftware(swOnly, { id: sw.id, version: 0, note: '메모' })
    // 자산 담당자(비용 조회)는 쓸 수 있다
    await updateSoftware(asCtx('u-am', ASSET_MANAGER), { id: sw.id, version: 1, expectedRaisePct: '1' })
  })
})

describe('관리 책임자의 인상률 — 자동 값이 없을 때만(13-221 · 리뷰 R-122)', () => {
  const OPEN = { 'cost.amount': { general: false, manager: true } }
  /** 소프트웨어 하나와 그 관리 책임자. ctx 는 금액을 관리 책임자에게 공개한 설정 */
  async function managed(name: string) {
    const p = await prisma.person.create({ data: { name: `${name} 담당`, email: `r122-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com` } })
    const sw = await prisma.software.create({ data: { name, type: 'SAAS', managerId: p.id } })
    return { sw, mgr: withVisibility(asUser(`u-${p.id.slice(0, 8)}`, p.id), OPEN), hidden: asUser(`u-${p.id.slice(0, 8)}`, p.id) }
  }
  const raiseOf = async (id: string) => (await prisma.software.findUniqueOrThrow({ where: { id } })).expectedRaisePct?.toString() ?? null

  it('자동 값이 없으면 쓴다 — 칸은 쓸 수 있고, 이력에 관리 책임자 표시와 경로가 남는다. 비우면 자동(null)', async () => {
    const { sw, mgr } = await managed('가 설계도구')
    expect(await findSoftwareRaise(mgr, sw.id)).toEqual({ admin: null, auto: { pct: 0, source: 'NONE' }, editable: true, summaryInput: true })
    await updateSoftwareRaise(mgr, { softwareId: sw.id, version: 0, expectedRaisePct: '4.5' })
    expect(await raiseOf(sw.id)).toBe('4.5')
    const [row] = await prisma.changeLog.findMany({ where: { entityId: sw.id, type: 'SW_UPDATE' } })
    expect(row!.after).toMatchObject({ expectedRaisePct: '4.5', byManager: true, path: '소프트웨어 상세 › 내년 예상 인상률' })
    expect(await findSoftwareRaise(mgr, sw.id)).toMatchObject({ admin: 4.5, editable: true })
    await updateSoftwareRaise(mgr, { softwareId: sw.id, version: 1, expectedRaisePct: null })
    expect(await raiseOf(sw.id)).toBeNull()
  })

  it('자동 값(갱신 기록 · 소비자물가)이 있으면 읽기만 — 화면을 거치지 않은 요청도 거절하고 값은 그대로', async () => {
    const { sw, mgr } = await managed('나 그림도구')
    await prisma.cpiRate.create({ data: { period: '2026-10', rate: '3.1' as never, source: 'ecos' } })
    expect(await findSoftwareRaise(mgr, sw.id)).toEqual({ admin: null, auto: { pct: 3.1, source: 'CPI' }, editable: false, summaryInput: false })
    await expect(updateSoftwareRaise(mgr, { softwareId: sw.id, version: 0, expectedRaisePct: '9' })).rejects.toBeInstanceOf(Forbidden)
    await expect(updateSoftwareRaise(mgr, { softwareId: sw.id, version: 0, expectedRaisePct: null })).rejects.toBeInstanceOf(Forbidden)
    expect(await raiseOf(sw.id)).toBeNull()

    const chained = await managed('다 메신저')
    const prev = await past(chained.sw.id, '메신저 앞', 1_000_000)
    await annual(chained.sw.id, '메신저 연간', 1_100_000, prev.id)
    expect(await findSoftwareRaise(chained.mgr, chained.sw.id)).toMatchObject({ auto: { pct: 10, source: 'CHAIN' }, editable: false })
    await expect(updateSoftwareRaise(chained.mgr, { softwareId: chained.sw.id, version: 0, expectedRaisePct: '1' })).rejects.toBeInstanceOf(Forbidden)
  })

  it('금액을 공개하지 않은 기본 설정 · 남의 소프트웨어는 칸이 없다(404)', async () => {
    const { sw, hidden } = await managed('라 백업')
    await expect(findSoftwareRaise(hidden, sw.id)).rejects.toBeInstanceOf(NotFound)
    await expect(updateSoftwareRaise(hidden, { softwareId: sw.id, version: 0, expectedRaisePct: '1' })).rejects.toBeInstanceOf(NotFound)
    const other = await managed('마 일정')
    await expect(findSoftwareRaise(other.mgr, sw.id)).rejects.toBeInstanceOf(NotFound)
    await expect(updateSoftwareRaise(other.mgr, { softwareId: sw.id, version: 0, expectedRaisePct: '1' })).rejects.toBeInstanceOf(NotFound)
    expect(await raiseOf(sw.id)).toBeNull()
  })

  it('비용 수정 권한자는 자동 값이 있어도 덮어쓴다 — 관리 책임자 표시 없이', async () => {
    const { sw } = await managed('바 문서')
    await prisma.cpiRate.create({ data: { period: '2026-10', rate: '3.1' as never, source: 'ecos' } })
    expect(await findSoftwareRaise(admin, sw.id)).toMatchObject({ auto: { source: 'CPI' }, editable: true })
    await updateSoftwareRaise(admin, { softwareId: sw.id, version: 0, expectedRaisePct: '-1.5' })
    expect(await raiseOf(sw.id)).toBe('-1.5')
    const [row] = await prisma.changeLog.findMany({ where: { entityId: sw.id, type: 'SW_UPDATE' } })
    expect(row!.after).not.toHaveProperty('byManager')
  })

  it('범위 밖은 막고, 화면이 본 판이 낡았으면 거절한다', async () => {
    const { sw, mgr } = await managed('사 메모')
    await expect(updateSoftwareRaise(mgr, { softwareId: sw.id, version: 0, expectedRaisePct: '100.5' })).rejects.toBeInstanceOf(Invalid)
    await updateSoftwareRaise(mgr, { softwareId: sw.id, version: 0, expectedRaisePct: '2' })
    await expect(updateSoftwareRaise(mgr, { softwareId: sw.id, version: 0, expectedRaisePct: '3' })).rejects.toBeInstanceOf(Conflict)
    expect(await raiseOf(sw.id)).toBe('2')
  })
})

describe('소비자물가 수집 — 응답을 흉내 낸다(실제 호출 없음)', () => {
  const KEY = 'test-key-must-not-leak'
  const ok = {
    StatisticSearch: {
      list_total_count: 3,
      row: [
        { STAT_CODE: '901Y009', TIME: '202501', DATA_VALUE: '115.71' },
        { STAT_CODE: '901Y009', TIME: '202502', DATA_VALUE: '116.08' },
        { STAT_CODE: '901Y009', TIME: '202601', DATA_VALUE: '118.27' },
        { STAT_CODE: '901Y009', TIME: '202602', DATA_VALUE: '118.53' },
      ],
    },
  }
  beforeEach(() => { process.env.ECOS_API_KEY = KEY })
  afterEach(() => { delete process.env.ECOS_API_KEY; vi.restoreAllMocks() })

  it('키가 없으면 아무것도 하지 않는다', async () => {
    delete process.env.ECOS_API_KEY
    const fetchJson = vi.fn()
    expect(await runCpiCollect(new Date(), fetchJson)).toEqual({ saved: 0, skipped: 'no-key' })
    expect(fetchJson).not.toHaveBeenCalled()
  })

  it('통계표 901Y009 · 월 · 총지수를 24개월 묻고, 12개월 앞 지수가 있는 달마다 상승률 한 줄 — 다시 돌면 이미 있는 달은 둔다', async () => {
    const fetchJson = vi.fn<(url: string) => Promise<unknown>>(async () => ok)
    expect(await runCpiCollect(new Date('2026-03-20T02:00:00Z'), fetchJson)).toEqual({ saved: 2, skipped: null })
    expect(fetchJson.mock.calls[0]![0]).toMatch(/\/StatisticSearch\/[^/]+\/json\/kr\/1\/36\/901Y009\/M\/202404\/202603\/0$/)
    const rows = await prisma.cpiRate.findMany({ orderBy: { period: 'asc' } })
    expect(rows.map((r) => [r.period, r.rate.toString(), r.source])).toEqual([['2026-01', '2.2', 'ecos'], ['2026-02', '2.1', 'ecos']])
    await prisma.cpiRate.update({ where: { period: '2026-01' }, data: { rate: '9.9' as never } })
    expect(await runCpiCollect(new Date('2026-03-20T02:00:00Z'), fetchJson)).toEqual({ saved: 0, skipped: null })
    expect((await prisma.cpiRate.findUniqueOrThrow({ where: { period: '2026-01' } })).rate.toString()).toBe('9.9')
  })

  it('데이터 없음은 오류가 아니다', async () => {
    const fetchJson = vi.fn(async () => ({ RESULT: { CODE: 'INFO-200', MESSAGE: '해당하는 데이터가 없습니다.' } }))
    expect(await runCpiCollect(new Date(), fetchJson)).toEqual({ saved: 0, skipped: 'no-data' })
  })

  it('키 오류 · 받지 못함은 던지고 기존 줄은 그대로 — 오류 문구 · 로그에 키가 없다', async () => {
    await prisma.cpiRate.create({ data: { period: '2026-01', rate: '2.2' as never, source: 'ecos' } })
    const said: string[] = []
    for (const level of ['info', 'warn', 'error'] as const) {
      vi.spyOn(log, level).mockImplementation(((...a: unknown[]) => { said.push(JSON.stringify(a)) }) as never)
    }
    const bad = vi.fn(async () => ({ RESULT: { CODE: 'INFO-100', MESSAGE: '인증키가 유효하지 않습니다.' } }))
    const e1 = await runCpiCollect(new Date(), bad).catch((e: Error) => e)
    expect(e1).toBeInstanceOf(Error)
    expect((e1 as Error).message).toContain('INFO-100')
    const down = vi.fn(async (url: string) => { throw new TypeError(`fetch failed ${url}`) })
    const e2 = await runCpiCollect(new Date(), down).catch((e: Error) => e)
    expect(e2).toBeInstanceOf(Error)
    for (const text of [(e1 as Error).message, (e2 as Error).message, ...said]) expect(text).not.toContain(KEY)
    expect(await prisma.cpiRate.count()).toBe(1)
  })
})

describe('요약 줄 "내년 예상 인상률" 칸 · "입력" 버튼(13-225 · 리뷰 R-125) — 버튼이 보이는 조건과 저장 판정이 같다', () => {
  const OPEN = { 'cost.amount': { general: false, manager: true } }
  async function managed(name: string) {
    const p = await prisma.person.create({ data: { name: `${name} 담당`, email: `r125-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com` } })
    const sw = await prisma.software.create({ data: { name, type: 'SAAS', managerId: p.id } })
    return { sw, open: withVisibility(asUser(`u-${p.id.slice(0, 8)}`, p.id), OPEN), shut: asUser(`u-${p.id.slice(0, 8)}`, p.id) }
  }
  /** 버튼(`summaryInput`)과 실제 저장이 같은 답인가 — 저장이 되면 값을 되돌려 다음 확인에 영향이 없게 한다 */
  async function sameAsSave(ctx: Ctx, swId: string) {
    const peek = await findSoftwareRaiseSummary(ctx, swId)
    const { version } = await prisma.software.findUniqueOrThrow({ where: { id: swId } })
    const saved = await updateSoftwareRaise(ctx, { softwareId: swId, version, expectedRaisePct: '1' }).then(() => true, (e: unknown) => e)
    if (saved === true) await updateSoftwareRaise(ctx, { softwareId: swId, version: version + 1, expectedRaisePct: null })
    return { peek, saved }
  }

  it('관리 책임자 × 자동 값 없음 — 금액 공개면 칸과 버튼, 저장도 된다. 비공개면 칸째 없고(null) 저장은 404', async () => {
    const { sw, open, shut } = await managed('가 설계도구')
    const a = await sameAsSave(open, sw.id)
    expect(a.peek).toMatchObject({ admin: null, auto: { source: 'NONE' }, summaryInput: true })
    expect(a.saved).toBe(true)
    const b = await sameAsSave(shut, sw.id)
    expect(b.peek).toBeNull()
    expect(b.saved).toBeInstanceOf(NotFound)
  })

  it('관리 책임자 × 자동 값 있음 — 금액 공개면 칸은 있고 버튼은 없으며 저장은 403. 비공개면 칸째 없다', async () => {
    const { sw, open, shut } = await managed('나 그림도구')
    await prisma.cpiRate.create({ data: { period: '2026-10', rate: '3.1' as never, source: 'ecos' } })
    const a = await sameAsSave(open, sw.id)
    expect(a.peek).toMatchObject({ auto: { pct: 3.1, source: 'CPI' }, summaryInput: false })
    expect(a.saved).toBeInstanceOf(Forbidden)
    expect(await findSoftwareRaiseSummary(shut, sw.id)).toBeNull()
  })

  it('비용 수정 권한자 — 칸은 있고 요약 줄 버튼은 없다(소프트웨어 수정 칸에서 입력, editable 은 참)', async () => {
    const { sw } = await managed('다 메신저')
    const a = await sameAsSave(admin, sw.id)
    expect(a.peek).toMatchObject({ editable: true, summaryInput: false })
    expect(a.saved).toBe(true)
  })

  it('남의 소프트웨어의 관리 책임자 — 금액을 관리 책임자에게 공개했어도 칸째 없고 저장은 404', async () => {
    const { sw } = await managed('라 백업')
    const other = await managed('마 일정')
    const a = await sameAsSave(other.open, sw.id)
    expect(a.peek).toBeNull()
    expect(a.saved).toBeInstanceOf(NotFound)
  })

  it('관리 책임자가 적은 값이 있어도 자동 값이 없으면 버튼은 그대로 — 고치거나 비울 수 있다', async () => {
    const { sw, open } = await managed('바 문서')
    await updateSoftwareRaise(open, { softwareId: sw.id, version: 0, expectedRaisePct: '4.5' })
    expect(await findSoftwareRaiseSummary(open, sw.id)).toMatchObject({ admin: 4.5, summaryInput: true })
  })
})

describe('요약 줄 세 칸(월간 비용 · 가장 이른 갱신 · 내년 예상 인상률)은 내년 예상을 숨기지 않으면 같은 판정(13-227 · 리뷰 R-128)', () => {
  async function managed(name: string) {
    const p = await prisma.person.create({ data: { name: `${name} 담당`, email: `r128-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}@example.com` } })
    const sw = await prisma.software.create({ data: { name, type: 'SAAS', managerId: p.id } })
    await annual(sw.id, `${name} 연간`, 1_200_000)
    return { sw, me: asUser(`u-${p.id.slice(0, 8)}`, p.id) }
  }
  /** 세 칸이 보이는가 — 둘 다 null 이면 칸째 없음, 둘 다 값이면 세 칸 모두 */
  async function cells(ctx: Ctx, swId: string) {
    const [cost, raise] = await Promise.all([findSoftwareSummaryCost(ctx, swId), findSoftwareRaiseSummary(ctx, swId)])
    expect(cost === null).toBe(raise === null)
    return cost
  }

  it('(가) 금액을 관리 책임자에게만 공개 — 맡은 관리 책임자에게 세 칸 모두, 맡지 않은 사람에게 세 칸 모두 없음', async () => {
    const OPEN = { 'cost.amount': { general: false, manager: true } }
    const { sw, me } = await managed('가 협업도구')
    const other = await managed('나 회의도구')
    const mine = await cells(withVisibility(me, OPEN), sw.id)
    expect(mine).toEqual({ monthlyKrw: '100000', renewOn: day(340), renewDays: 340 })
    expect(await cells(withVisibility(other.me, OPEN), sw.id)).toBeNull()
  })

  it('(나) 금액 비공개 — 관리 책임자에게도 세 칸 모두 없음', async () => {
    const { sw, me } = await managed('다 그림도구')
    expect(await cells(me, sw.id)).toBeNull()
  })

  it('(다) `cost.amount` 조회 권한자 — 맡지 않아도 세 칸 모두', async () => {
    const { sw } = await managed('라 설계도구')
    const viewer = withVisibility(asCtx('u-r128-viewer', ASSET_MANAGER), { 'cost.amount': { general: true, manager: false } })
    expect(await cells(viewer, sw.id)).toMatchObject({ monthlyKrw: '100000', renewOn: day(340) })
    expect(await cells(admin, sw.id)).toMatchObject({ monthlyKrw: '100000' })
  })

  it('없는 소프트웨어 — 칸째 없음(null)', async () => {
    expect(await findSoftwareSummaryCost(admin, '00000000-0000-4000-8000-000000000000')).toBeNull()
  })
})

describe('내년 예상 비용을 숨김(cost.forecast) — 비용 권한이 있어도 최고 관리자가 아니면 값도 인상률도 없다(리뷰 R-426)', () => {
  const HIDE = { 'cost.forecast': { general: false, manager: false, reader: false }, 'cost.amount': { general: true, manager: true } }
  const NO = { expectedRaisePct: '7' }

  it('비용 수정 권한자 · 맡은 관리 책임자 · 금액이 공개된 일반 사용자 모두 막히고, 최고 관리자는 읽고 쓴다', async () => {
    const p = await prisma.person.create({ data: { name: '가상 담당', email: `r426-${Date.now().toString(36)}@example.com` } })
    const sw = await prisma.software.create({ data: { name: '가 협업도구', type: 'SAAS', managerId: p.id } })
    await annual(sw.id, '협업도구 연간', 1_200_000)
    await updateSoftware(admin, { id: sw.id, version: 0, expectedRaisePct: '5' })

    const blocked = [
      withVisibility(admin, HIDE),
      withVisibility(asCtx('u-r426-am', ASSET_MANAGER, p.id), HIDE),
      withVisibility(asUser('u-r426-mgr', p.id), HIDE),
      withVisibility(asUser('u-r426-user'), HIDE),
    ]
    for (const ctx of blocked) {
      await expect(getForecastFinance(ctx)).rejects.toBeInstanceOf(NotFound)
      expect(await findSoftwareRaiseSummary(ctx, sw.id)).toBeNull()
      await expect(updateSoftwareRaise(ctx, { softwareId: sw.id, version: 1, ...NO })).rejects.toBeInstanceOf(NotFound)
      await expect(updateSoftware(ctx, { id: sw.id, version: 1, ...NO })).rejects.toThrow()
      // 지금 금액은 그대로 보인다 — 숨긴 것은 내년 예상뿐이다
      expect(await findSoftwareSummaryCost(ctx, sw.id)).toMatchObject({ monthlyKrw: '100000' })
    }
    // 소프트웨어 수정 권한이 있으면 다른 칸은 그대로 고친다
    await expect(updateSoftware(withVisibility(admin, HIDE), { id: sw.id, version: 1, ...NO })).rejects.toBeInstanceOf(Forbidden)
    await updateSoftware(withVisibility(admin, HIDE), { id: sw.id, version: 1, note: '메모' })
    expect((await prisma.software.findUniqueOrThrow({ where: { id: sw.id } })).expectedRaisePct?.toString()).toBe('5')

    const su = withVisibility(asSuper('u-r426-su'), HIDE)
    expect(await getForecastFinance(su)).toMatchObject({ thisYearKrw: '1200000', nextYearKrw: '1260000' })
    expect(await findSoftwareRaiseSummary(su, sw.id)).toMatchObject({ admin: 5, editable: true })
    await updateSoftwareRaise(su, { softwareId: sw.id, version: 2, ...NO })
  })
})
