// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 계약 갱신 사슬 · 연도별 비용(03-decisions 13-166, 02-data-model `contract.previousId`, 리뷰 R-72).
// 갱신 저장 → previousId · 앞 계약은 그대로, 다른 대상 · 자기 자신 · 고리는 409, 앞 계약을 지우면 이 칸만 빈다,
// 사슬 셋의 연도별 금액 · 전년 대비 %, 갱신 등록 화면에 채울 값과 그 권한(없음 · 갱신 없는 계약 · 권한 없음은 404 · 403).
// 갱신한 계약(뒤 계약이 있음)은 갱신 창에서 빠지고 남은 날도 없으며, 뒤 계약을 지우면 돌아온다(03-decisions 13-169 ② · 13-170, 리뷰 R-73 · R-74).
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만든다. 이름은 지어낸 것이다(03-decisions 13-150).
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { Conflict, Forbidden, NotFound } from '@/core/domain/errors'
import { createPlan, createSoftware } from '@/modules/account/service'
import {
  countRenewals, createContract, deleteContract, getContract, getRenewDraft, getTargetCosts, listContractYears, listPlanRenewals,
  listPreviousChoices, listRenewals, listSoftwareRenewals, terminateContract, updateContract,
  type ContractInput,
} from '../service'
import { kstToday, shiftDays } from '@/core/domain/day'
import { listContractYears as readsYears } from '../reads'
import { OLD_ADMIN, asCtx, asUser } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)
const viewer: Ctx = asCtx('u-view', { cost: 1 })
const outsider: Ctx = asUser('u-none')

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

async function software(name: string) {
  return createSoftware(admin, { name, vendor: null, type: 'SAAS', note: null })
}

function contract(over: Partial<ContractInput> & { softwareIds?: string[] }) {
  return createContract(admin, {
    name: '예시 디자인 도구 연간', vendor: '예시 공급사', cycle: 'ANNUAL', amount: '2400000', currency: 'KRW',
    startDate: '2024-12-01', endDate: '2025-11-30', renewDate: null, autoRenew: true,
    ...over,
  })
}

describe('갱신 저장 — 새 계약의 previousId 가 앞 계약, 앞 계약은 바뀌지 않는다', () => {
  it('같은 대상의 앞 계약을 받으면 저장하고, 앞 계약의 값 · version 은 그대로다', async () => {
    const sw = await software('예시 디자인 도구')
    const prev = await contract({ softwareIds: [sw.id] })
    const before = await getContract(admin, prev.id)

    const next = await contract({
      name: '예시 디자인 도구 연간', amount: '2600000', startDate: '2025-12-01', endDate: '2026-11-30',
      softwareIds: [sw.id], previousId: prev.id,
    })
    expect((await getContract(admin, next.id)).previousId).toBe(prev.id)
    expect(before.renewed).toBe(false)
    expect(before.renewDays).toEqual(expect.any(Number))
    // 저장한 값 · version 은 그대로 — 뒤 계약이 생겼다는 표시(`renewed`, 13-169 ② 리뷰 R-73)가 켜지고 남은 날이 빈다(13-170, 리뷰 R-74)
    expect(await getContract(admin, prev.id)).toEqual({ ...before, renewed: true, renewDays: null })
    // 변경 이력의 "생성" 기록에 앞 계약 칸이 남는다(06-glossary 항목 이름 "이전 계약")
    const log = await prisma.changeLog.findFirst({ where: { entityId: next.id, type: 'CONTRACT_CREATE' } })
    expect((log!.after as { previousId: string }).previousId).toBe(prev.id)
  })

  it('다른 대상의 앞 계약 · 없는 앞 계약은 409 — 계약을 만들지 않는다', async () => {
    const a = await software('예시 문서 도구')
    const b = await software('예시 화상 회의')
    const prev = await contract({ softwareIds: [a.id] })
    await expect(contract({ softwareIds: [b.id], previousId: prev.id })).rejects.toThrow(Conflict)
    await expect(contract({ softwareIds: [b.id], previousId: '00000000-0000-4000-8000-000000000000' })).rejects.toThrow(Conflict)
    expect(await prisma.contract.count()).toBe(1)
  })

  it('소프트웨어 전체 계약과 그 한 플랜의 계약은 같은 대상이 아니다 — 대상 줄 하나가 같으면 받는다', async () => {
    const sw = await software('예시 협업 도구')
    const plan = await createPlan(admin, { softwareId: sw.id, name: '팀', seatTotal: 10, unitPrice: null, currency: null })
    const whole = await contract({ softwareIds: [sw.id] })
    await expect(contract({ softwareIds: [sw.id], planBySoftware: { [sw.id]: plan.id }, previousId: whole.id })).rejects.toThrow(Conflict)
    const other = await software('예시 메신저')
    // 대상이 둘 — 하나만 겹쳐도 같은 대상이다(해마다 대상 하나를 더해도 이어진다)
    const next = await contract({ softwareIds: [sw.id, other.id], previousId: whole.id })
    expect((await getContract(admin, next.id)).previousId).toBe(whole.id)
  })
})

describe('이전 계약 고르기 — 자기 자신 · 고리는 409, 비우면 사슬에서 뺀다', () => {
  it('자기 자신 · 뒤 계약을 앞 계약으로 고르면 409, 같은 대상의 예전 계약은 잇는다', async () => {
    const sw = await software('예시 일정 도구')
    const a = await contract({ name: '1년차', softwareIds: [sw.id] })
    const b = await contract({ name: '2년차', startDate: '2025-12-01', endDate: '2026-11-30', softwareIds: [sw.id], previousId: a.id })
    const c = await contract({ name: '3년차', startDate: '2026-12-01', endDate: '2027-11-30', softwareIds: [sw.id] })

    const v = async (id: string) => (await getContract(admin, id)).version
    await expect(updateContract(admin, { id: a.id, version: await v(a.id), previousId: a.id })).rejects.toThrow(Conflict)
    // a ← b 인데 a 의 앞을 b 로 — 고리
    await expect(updateContract(admin, { id: a.id, version: await v(a.id), previousId: b.id })).rejects.toThrow(Conflict)
    expect((await getContract(admin, a.id)).previousId).toBeNull()

    // 예전 계약을 사슬에 잇는다 — c 의 앞을 b 로
    await updateContract(admin, { id: c.id, version: await v(c.id), previousId: b.id })
    expect((await getContract(admin, c.id)).previousId).toBe(b.id)
    // 그러면 a 의 앞을 c 로 두는 것도 고리다(a ← b ← c)
    await expect(updateContract(admin, { id: a.id, version: await v(a.id), previousId: c.id })).rejects.toThrow(Conflict)

    // 비우면 사슬에서 뺀다
    await updateContract(admin, { id: c.id, version: await v(c.id), previousId: null })
    expect((await getContract(admin, c.id)).previousId).toBeNull()
  })

  it('대상을 바꿔 앞 계약 · 다음 계약과 하나도 겹치지 않게 되면 409', async () => {
    const sw = await software('예시 설계 도구')
    const other = await software('예시 그림 도구')
    const a = await contract({ softwareIds: [sw.id] })
    const b = await contract({ startDate: '2025-12-01', endDate: '2026-11-30', softwareIds: [sw.id], previousId: a.id })
    const v = async (id: string) => (await getContract(admin, id)).version
    // b 의 대상을 다른 것으로 — 앞 계약 a 와 겹치지 않는다
    await expect(updateContract(admin, { id: b.id, version: await v(b.id), softwareIds: [other.id] })).rejects.toThrow(Conflict)
    // a 의 대상을 다른 것으로 — 다음 계약 b 와 겹치지 않는다
    await expect(updateContract(admin, { id: a.id, version: await v(a.id), softwareIds: [other.id] })).rejects.toThrow(Conflict)
    // 하나를 남기면 된다
    await updateContract(admin, { id: b.id, version: await v(b.id), softwareIds: [sw.id, other.id] })
  })

  it('고르기 칸의 선택지 — 같은 대상의 계약만, 자기 자신 · 자기 뒤 계약은 없다', async () => {
    const sw = await software('예시 보안 도구')
    const other = await software('예시 백업 도구')
    const a = await contract({ name: '보안 1년차', softwareIds: [sw.id] })
    const b = await contract({ name: '보안 2년차', startDate: '2025-12-01', endDate: '2026-11-30', softwareIds: [sw.id], previousId: a.id })
    const c = await contract({ name: '보안 3년차', startDate: '2026-12-01', endDate: '2027-11-30', softwareIds: [sw.id], previousId: b.id })
    await contract({ name: '다른 대상', softwareIds: [other.id] })

    expect((await listPreviousChoices(admin, c.id)).map((r) => r.name)).toEqual(['보안 2년차', '보안 1년차'])
    // a 의 뒤(b · c)는 고를 수 없다
    expect(await listPreviousChoices(admin, a.id)).toEqual([])
    await expect(listPreviousChoices(viewer, c.id)).rejects.toThrow(Forbidden)
    await expect(listPreviousChoices(outsider, c.id)).rejects.toThrow(NotFound)
  })
})

describe('앞 계약을 지우면 — 이 칸만 빈다(SET NULL)', () => {
  it('결제 없는 앞 계약을 지우면 다음 계약은 남고 previousId 가 비며, 연도별 비용은 한 줄이다', async () => {
    const sw = await software('예시 번역 도구')
    const a = await contract({ softwareIds: [sw.id] })
    const b = await contract({ startDate: '2025-12-01', endDate: '2026-11-30', softwareIds: [sw.id], previousId: a.id })
    await deleteContract(admin, a.id)
    const left = await getContract(admin, b.id)
    expect(left.previousId).toBeNull()
    expect(left.amount).toBe('2400000')
    expect((await listContractYears(admin, b.id)).map((y) => y.id)).toEqual([b.id])
  })
})

describe('연도별 비용 — 사슬 전체, 오래된 순, 원화, 전년 대비', () => {
  it('사슬 셋 — 어느 계약에서 읽어도 같은 세 줄, 외화는 그 계약의 환율로 원화', async () => {
    const sw = await software('예시 분석 도구')
    const y1 = await contract({ name: '분석 2024', amount: '2400000', softwareIds: [sw.id] })
    const y2 = await contract({
      name: '분석 2025', amount: '2600000', startDate: '2025-12-01', endDate: '2026-11-30', softwareIds: [sw.id], previousId: y1.id,
    })
    // 외화 — 직접 적은 환율로 원화(2,000 USD × 1,350 = 2,700,000)
    const y3 = await contract({
      name: '분석 2026', amount: '2000', currency: 'USD', fxAuto: false, fxRate: '1350', fxSource: '예시 근거',
      startDate: '2026-12-01', endDate: '2027-11-30', softwareIds: [sw.id], previousId: y2.id,
    })
    for (const id of [y1.id, y2.id, y3.id]) {
      const rows = await listContractYears(admin, id)
      expect(rows.map((r) => [r.year, r.startDate, r.endDate, r.amountKrw, r.changePct])).toEqual([
        [2024, '2024-12-01', '2025-11-30', '2400000', null],
        [2025, '2025-12-01', '2026-11-30', '2600000', 8.3],
        [2026, '2026-12-01', '2027-11-30', '2700000', 3.8],
      ])
    }
    // reads 창구로 여는 것도 같은 함수다
    expect(await readsYears(admin, y2.id)).toEqual(await listContractYears(admin, y2.id))
  })

  it('월간 → 연간으로 이어지면 금액은 주기 한 번 치 그대로 · 주기가 다른 줄의 전년 대비는 null(13-174 ⑤, 리뷰 R-86 나)', async () => {
    const sw = await software('예시 회의 도구')
    const m1 = await contract({
      name: '회의 월간 2025', cycle: 'MONTHLY', amount: '150000', startDate: '2025-01-01', endDate: '2025-12-31', softwareIds: [sw.id],
    })
    const m2 = await contract({
      name: '회의 월간 2026', cycle: 'MONTHLY', amount: '165000', startDate: '2026-01-01', endDate: '2026-12-31',
      softwareIds: [sw.id], previousId: m1.id,
    })
    const a3 = await contract({
      name: '회의 연간 2027', cycle: 'ANNUAL', amount: '1800000', startDate: '2027-01-01', endDate: '2027-12-31',
      softwareIds: [sw.id], previousId: m2.id,
    })
    const rows = await listContractYears(admin, a3.id)
    expect(rows.map((r) => [r.year, r.cycle, r.amountKrw, r.changePct])).toEqual([
      [2025, 'MONTHLY', '150000', null],
      [2026, 'MONTHLY', '165000', 10],
      // 한 달 치 165,000 과 한 해 치 1,800,000 은 견주지 않는다 — 견주면 +990.9%
      [2027, 'ANNUAL', '1800000', null],
    ])
  })

  it('사슬이 이 계약뿐이면 한 줄 · 전년 대비 없음, 비용 조회 권한이 없으면 404', async () => {
    const sw = await software('예시 단독 도구')
    const only = await contract({ softwareIds: [sw.id] })
    const rows = await listContractYears(viewer, only.id)
    expect(rows).toHaveLength(1)
    expect(rows[0]!.changePct).toBeNull()
    await expect(listContractYears(outsider, only.id)).rejects.toThrow(NotFound)
    await expect(listContractYears(admin, '00000000-0000-4000-8000-000000000000')).rejects.toThrow(NotFound)
  })
})

describe('갱신 등록 화면에 채울 값 — ?renewFrom=', () => {
  it('대상 · 이름 · 거래처 · 주기 · 금액 · 통화 · 자동 갱신, 기간은 종료일 다음 날부터 같은 길이', async () => {
    const sw = await software('예시 그룹웨어')
    const plan = await createPlan(admin, { softwareId: sw.id, name: '기업', seatTotal: 50, unitPrice: null, currency: null })
    const prev = await contract({ softwareIds: [sw.id], planBySoftware: { [sw.id]: plan.id } })
    const d = await getRenewDraft(admin, prev.id)
    expect(d).toEqual({
      previous: { id: prev.id, name: '예시 디자인 도구 연간', startDate: '2024-12-01', endDate: '2025-11-30', amount: '2400000', currency: 'KRW' },
      name: '예시 디자인 도구 연간', vendor: '예시 공급사', cycle: 'ANNUAL', amount: '2400000', currency: 'KRW', autoRenew: true,
      startDate: '2025-12-01', endDate: '2026-11-30', months: 12, renewDate: null,
      softwareIds: [sw.id], planBySoftware: { [sw.id]: plan.id }, assets: [],
    })
  })

  it('갱신일은 앞 계약의 간격을 잇는다 — 종료 15일 전이면 새 종료 15일 전(13-174 ②)', async () => {
    const sw = await software('예시 회계 도구')
    const prev = await contract({ softwareIds: [sw.id], renewDate: '2025-11-15' })
    const d = await getRenewDraft(admin, prev.id)
    expect([d.endDate, d.renewDate]).toEqual(['2026-11-30', '2026-11-15'])
  })

  it('외화 계약 — 환율은 잇지 않고, 오늘 고시 한 줄로 앞날 시작의 갱신이 저장된다(13-174 ① · ②)', async () => {
    const today = kstToday()
    await prisma.fxRate.create({
      data: { date: new Date(`${today}T00:00:00.000Z`), currency: 'USD', rate: '1400' as unknown as never, source: '한국수출입은행 매매기준율' },
    })
    const sw = await software('예시 협업 도구')
    // 앞 계약 — 환율을 직접 적었고, 종료 25일 전 · 갱신일은 종료 15일 전
    const prev = await contract({
      name: '협업 도구 연간(외화)', amount: '1200', currency: 'USD', fxAuto: false, fxRate: '1380', fxSource: '예시 근거',
      startDate: shiftDays(today, -339), endDate: shiftDays(today, 25), renewDate: shiftDays(today, 10), softwareIds: [sw.id],
    })
    const d = await getRenewDraft(admin, prev.id)
    expect(d.startDate).toBe(shiftDays(today, 26))
    expect(d.renewDate).toBe(shiftDays(d.endDate, -15))
    expect(d).not.toHaveProperty('fxRate')
    expect(d).not.toHaveProperty('fxAuto')

    // 화면이 채운 그대로(환율 칸은 자동 적용) 저장 — 전에는 "고시가 … 자로 n일 지났습니다" 로 막혔다
    const { previous, assets, ...draft } = d
    const next = await createContract(admin, { ...draft, assetIds: assets.map((a) => a.id), fxAuto: true, previousId: previous.id })
    const got = await getContract(admin, next.id)
    expect([got.fxAuto, got.fxRate, got.fxSource]).toEqual([true, '1400', `한국수출입은행 매매기준율 ${today}`])
    expect(got.renewDate).toBe(d.renewDate)
    expect(got.previousId).toBe(prev.id)
  })

  it('없는 계약 · 일회성 · 해지한 계약은 404, 조회만 있으면 403, 비용 권한이 없으면 404', async () => {
    const sw = await software('예시 장비 구매')
    const once = await contract({ name: '구매', cycle: 'ONETIME', softwareIds: [sw.id] })
    const live = await contract({ name: '유지보수', softwareIds: [sw.id] })
    const ended = await contract({ name: '끝난 유지보수', softwareIds: [sw.id] })
    await terminateContract(admin, { id: ended.id, version: (await getContract(admin, ended.id)).version, on: '2025-06-30' })

    await expect(getRenewDraft(admin, '00000000-0000-4000-8000-000000000000')).rejects.toThrow(NotFound)
    await expect(getRenewDraft(admin, once.id)).rejects.toThrow(NotFound)
    await expect(getRenewDraft(admin, ended.id)).rejects.toThrow(NotFound)
    await expect(getRenewDraft(viewer, live.id)).rejects.toThrow(Forbidden)
    await expect(getRenewDraft(outsider, live.id)).rejects.toThrow(NotFound)
    // 등록도 같은 권한 — 조회만 있는 사람이 previousId 를 실어 보내도 만들지 않는다
    await expect(createContract(viewer, {
      name: '몰래 갱신', vendor: null, cycle: 'ANNUAL', amount: '1', currency: 'KRW', startDate: '2025-12-01', endDate: '2026-11-30',
      renewDate: null, autoRenew: false, softwareIds: [sw.id], previousId: live.id,
    })).rejects.toThrow(Forbidden)
  })
})

describe('갱신한 계약은 갱신 창에서 빠진다 — 뒤 계약을 지우면 돌아온다(13-169 ②, 리뷰 R-73)', () => {
  /** 오늘(한국 날짜)에서 n 일 — 앞 계약은 갱신일이 지났고, 뒤 계약은 90일 창 밖에서 갱신한다 */
  const day = (n: number) => {
    const d = new Date(`${kstToday()}T00:00:00.000Z`)
    d.setUTCDate(d.getUTCDate() + n)
    return d.toISOString().slice(0, 10)
  }

  it('갱신 목록 · 건수 · 소프트웨어 갱신일 · 플랜별 갱신일 · 대상별 갱신일, 그리고 "갱신" 단추 · 갱신 초안', async () => {
    const sw = await software('예시 설계 도구')
    const plan = await createPlan(admin, { softwareId: sw.id, name: '팀', seatTotal: 10, unitPrice: null, currency: null })
    const prev = await contract({ startDate: day(-400), endDate: day(-36), softwareIds: [sw.id] })
    const look = async () => {
      const bySw = await listSoftwareRenewals(admin, [{ id: sw.id, plans: [{ id: plan.id, name: '팀' }] }])
      return {
        ids: (await listRenewals(admin)).map((r) => r.contractId),
        count: await countRenewals(admin),
        software: bySw.bySoftware.get(sw.id) ?? null,
        plan: bySw.byPlan.get(plan.id) ?? null,
        planOnDetail: (await listPlanRenewals(admin, sw.id)).map((p) => p.renewOn),
        target: (await getTargetCosts(admin, [sw.id])).get(sw.id)?.renewOn ?? null,
      }
    }
    const waiting = { ids: [prev.id], count: 1, software: day(-36), plan: day(-36), planOnDetail: [day(-36)], target: day(-36) }
    expect(await look()).toEqual(waiting)

    // 갱신 — 앞 계약은 갱신을 처리했다. 창에는 뒤 계약의 갱신일(330일 뒤)만 남는다
    const next = await contract({ startDate: day(-35), endDate: day(330), softwareIds: [sw.id], previousId: prev.id })
    expect(await look()).toEqual({ ids: [], count: 0, software: day(330), plan: day(330), planOnDetail: [day(330)], target: day(330) })
    expect((await listRenewals(admin, 400)).map((r) => r.contractId)).toEqual([next.id])
    // 계약 자체는 그대로 — 진행 중 · 갱신일 날짜. 남은 날(13-170, 리뷰 R-74) · "갱신" 단추 · 갱신 초안만 없다
    const done = await getContract(admin, prev.id)
    expect(done.renewed).toBe(true)
    expect(done.renewDays).toBeNull()
    expect(done.endDate).toBe(day(-36))
    expect(done.terminatedAt).toBeNull()
    expect((await getContract(admin, next.id)).renewed).toBe(false)
    await expect(getRenewDraft(admin, prev.id)).rejects.toThrow(NotFound)
    expect((await getRenewDraft(admin, next.id)).previous.id).toBe(next.id)

    // 뒤 계약을 지우면(SET NULL) 앞 계약이 다시 창에 든다 — 놓친 계약이 조용히 사라지지 않게
    await deleteContract(admin, next.id)
    expect(await look()).toEqual(waiting)
    const back = await getContract(admin, prev.id)
    expect(back.renewed).toBe(false)
    // 남은 날도 다시 보인다(13-170)
    expect(back.renewDays).toBe(-36)
    expect((await getRenewDraft(admin, prev.id)).previous.id).toBe(prev.id)
  })

  it('"이전 계약" 고르기로 예전 계약을 이어도 같다 — 수정으로 잇고 끊으면 창에서 빠졌다 돌아온다', async () => {
    const sw = await software('예시 측량 도구')
    const a = await contract({ name: '1년차', startDate: day(-400), endDate: day(-36), softwareIds: [sw.id] })
    const b = await contract({ name: '2년차', startDate: day(-35), endDate: day(330), softwareIds: [sw.id] })
    expect((await listRenewals(admin)).map((r) => r.contractId)).toEqual([a.id])
    const v = async (id: string) => (await getContract(admin, id)).version
    await updateContract(admin, { id: b.id, version: await v(b.id), previousId: a.id })
    expect((await listRenewals(admin)).map((r) => r.contractId)).toEqual([])
    expect(await countRenewals(admin)).toBe(0)
    await updateContract(admin, { id: b.id, version: await v(b.id), previousId: null })
    expect((await listRenewals(admin)).map((r) => r.contractId)).toEqual([a.id])
    expect(await countRenewals(admin)).toBe(1)
  })
})
