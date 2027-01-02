// DB 를 쓰는 테스트다. npm run test:db 로 돌린다.
// 일회성 계약은 갱신이 없다(03-decisions 13-151, 리뷰 R-63 나) — 90일 안 갱신(90일) · 급한 일의 창(30일)을 쓰는 모든 목록 · 수에서 빠진다.
// 테스트는 층 검사의 예외라 다른 모듈의 service 를 직접 불러 밑자료를 만들고, 갱신을 읽는 위 층(expiry)도 함께 본다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { kstToday } from '@/core/domain/day'
import { createPlan, createSoftware } from '@/modules/account/service'
import { registerAsset } from '@/modules/lifecycle/service'
import { countDueSoon, getExpiryDigest, listDueSoon } from '@/modules/expiry/service'
import {
  countRenewals, createContract, getContract, getTargetCosts, listContracts, listPlanRenewals, listRenewals, listSoftwareRenewals,
} from '../service'
import { contractButtons } from '../rules'
import { OLD_ADMIN, asCtx } from '@/tests/ctx'

const admin: Ctx = asCtx('u-admin', OLD_ADMIN)

function day(n: number): string {
  const d = new Date(`${kstToday()}T00:00:00.000Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

/** 소프트웨어 하나에 플랜 하나, 그 플랜을 가리키는 계약 하나 */
async function contractOn(name: string, cycle: 'ONETIME' | 'ANNUAL', endDate: string) {
  const sw = await createSoftware(admin, { name: `${name} SW`, vendor: null, type: 'SAAS', note: null })
  const plan = await createPlan(admin, { softwareId: sw.id, name: '기본', seatTotal: 5, unitPrice: null, currency: null })
  const c = await createContract(admin, {
    name, vendor: null, cycle, amount: '1200000', currency: 'KRW',
    startDate: day(-200), endDate, renewDate: null, autoRenew: false,
    softwareIds: [sw.id],
  })
  return { sw, plan, c }
}

describe('일회성 계약은 갱신이 없다(13-151)', () => {
  it('종료일이 30일 안 · 이미 지난 일회성 계약은 어느 갱신 목록 · 수에도 들지 않는다', async () => {
    const soon = await contractOn('설치 용역', 'ONETIME', day(10))
    const past = await contractOn('구매 계약', 'ONETIME', day(-40))
    const annual = await contractOn('연간 구독', 'ANNUAL', day(20))

    // 갱신 창 — 대시보드 "90일 안 계약 갱신" · 비용 "갱신이 다가온 계약" · 만료 알림이 이것을 읽는다
    expect((await listRenewals(admin)).map((r) => r.name)).toEqual(['연간 구독'])
    expect(await countRenewals(admin)).toBe(1)
    expect((await listRenewals(admin, 30)).map((r) => r.name)).toEqual(['연간 구독'])

    // 만료 알림 · 오늘 할 일 "계약 갱신" · 곧 만료
    expect((await getExpiryDigest(admin)).renewal.map((r) => r.label)).toEqual(['연간 구독'])
    expect((await countDueSoon(admin)).contracts).toEqual({ total: 1, past: 0 })
    expect((await listDueSoon(admin)).map((r) => r.label)).toEqual(['연간 구독'])

    // 계약 목록 · 상세 — 남은 날이 없고 "90일 안 갱신" 필터에 들지 않는다. 기간 · 종료일은 그대로다
    const rows = await listContracts(admin)
    for (const c of [soon.c, past.c]) {
      const row = rows.find((r) => r.id === c.id)!
      expect(row.renewDays).toBeNull()
      expect(contractButtons(row)).toEqual(['live'])
      const one = await getContract(admin, c.id)
      expect(one.renewDays).toBeNull()
      expect(one.endDate).toBe(c.id === soon.c.id ? day(10) : day(-40))
    }
    expect(contractButtons(rows.find((r) => r.id === annual.c.id)!)).toEqual(['live', 'renew'])

    // 소프트웨어 "90일 안 갱신"(목록의 대상 비용) · 플랜별 갱신일
    const costs = await getTargetCosts(admin, [soon.sw.id, past.sw.id, annual.sw.id])
    expect(costs.get(soon.sw.id)?.renewDays ?? null).toBeNull()
    expect(costs.get(past.sw.id)?.renewDays ?? null).toBeNull()
    expect(costs.get(annual.sw.id)?.renewDays).toBe(20)
    expect((await listPlanRenewals(admin, soon.sw.id)).map((p) => p.renewOn)).toEqual([null])
    const sr = await listSoftwareRenewals(admin, [soon, past, annual].map((x) => ({ id: x.sw.id, plans: [{ id: x.plan.id, name: '기본' }] })))
    expect(sr.bySoftware.get(soon.sw.id)).toBeNull()
    expect(sr.bySoftware.get(past.sw.id)).toBeNull()
    expect(sr.bySoftware.get(annual.sw.id)).toBe(day(20))
    expect(sr.byPlan.get(soon.plan.id)).toBeNull()
  })

  it('일회성 하드웨어 구매 계약도 같다 — 종료일은 보증 · 내용연수의 끝이지 갱신일이 아니다', async () => {
    const a = await registerAsset(admin, {
      name: '노트북 1', serial: null, classId: null, attrs: {},
      model: null, osProduct: null, osRelease: null, osEdition: null, warrantyUntil: null, eolUntil: null,
    })
    await createContract(admin, {
      name: '노트북 구매', vendor: null, cycle: 'ONETIME', amount: '1500000', currency: 'KRW',
      startDate: day(-400), endDate: day(-5), renewDate: null, autoRenew: false, assetIds: [a.id],
    })
    expect(await listRenewals(admin)).toEqual([])
    expect((await getTargetCosts(admin, [a.id])).get(a.id)?.renewDays ?? null).toBeNull()
  })
})
