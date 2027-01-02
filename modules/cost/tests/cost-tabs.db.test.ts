// 비용·계약의 탭 한 줄(01-structure R-336 완료 조건 · 03-decisions 13-393 ② · screens/cost "비용·계약의 탭").
// 표시된 탭과 그 화면의 판정이 같은지 본다 — 탭이 보이면 화면의 service 가 열리고, 탭이 없으면 404 다.
// DB 를 쓰는 테스트다(service 가 열리는 쪽은 실제로 읽는다). 이름은 지어낸 것이다.
import { afterAll, beforeEach, describe, expect, it } from 'vitest'
import { prisma } from '@/core/infra/db'
import { cleanDb as clean } from '@/tests/db/clean'
import type { Ctx } from '@/core/domain/auth/ctx'
import { NotFound } from '@/core/domain/errors'
import { navMatches, tabsOf } from '@/core/slots'
import { getForecastFinance, getHardwareFinance, getIdleSeatsFinance, getRenewalsFinance, getTeamCostFinance } from '../service'
import { canSeeCostCompare } from '../visibility'
import { OLD_ADMIN, asCtx, asSuper, asUser, withVisibility } from '@/tests/ctx'

beforeEach(clean)
afterAll(async () => { await clean(); await prisma.$disconnect() })

const ALL = ['월별 비용', '비교', '계약', '갱신 예정', '미사용 시트', '감가상각', '내년 예상']
const on = { general: true, manager: true }
const off = { general: false, manager: false }

/** 비용 조회 권한이 있는 관리자에게 대시보드 공개 설정 둘을 켜고 끈다 */
const reader = (sw: boolean, hw: boolean): Ctx => withVisibility(asCtx('u-tabs', OLD_ADMIN), {
  'cost.dashSoftware': sw ? on : off, 'cost.dashHardware': hw ? on : off, 'cost.amount': on,
})

/** 화면이 열리는가 — 404 면 false, 그 밖의 오류는 테스트 실패 */
async function opens(p: Promise<unknown>): Promise<boolean> {
  try { await p; return true } catch (e) { if (e instanceof NotFound) return false; throw e }
}

const screens: Record<string, (ctx: Ctx) => Promise<unknown>> = {
  '/finance/renewals': (ctx) => getRenewalsFinance(ctx, { range: 12, currency: 'all' }),
  '/finance/idle-seats': (ctx) => getIdleSeatsFinance(ctx, { months: 12 }),
  '/finance/hardware': (ctx) => getHardwareFinance(ctx, null),
  '/finance/forecast': (ctx) => getForecastFinance(ctx),
}

// `cost` 조회 권한이 있으면 공개 설정과 관계없이 그 정보가 보인다(07-permissions "정보 공개 범위", `canSeeField`). 그래서 공개 설정을
// 끈 비용 조회 역할도 일곱 탭을 모두 본다 — 탭 판정이 화면 판정과 같은 함수라 결과도 같다
const HIDE_FORECAST = { 'cost.forecast': { general: false, manager: false, reader: false } }
const cases: [string, Ctx, string[]][] = [
  ['최고 관리자', asSuper('u-tabs-super'), ALL],
  ['비용 조회 · 공개 둘 다', reader(true, true), ALL],
  ['비용 조회 · 하드웨어 비용만 숨김', reader(true, false), ALL],
  ['비용 조회 · 공개 없음', reader(false, false), ALL],
  // 내년 예상 비용을 숨기면 비용 조회 권한이 있어도 그 탭만 빠지고 주소로 열어도 404(리뷰 R-427)
  ['비용 조회 · 내년 예상 비용 숨김', withVisibility(reader(true, true), HIDE_FORECAST), ALL.filter((t) => t !== '내년 예상')],
  ['최고 관리자 · 내년 예상 비용 숨김', withVisibility(asSuper('u-tabs-super'), HIDE_FORECAST), ALL],
]

describe('비용·계약의 탭 — 한 줄 일곱 개, 표시된 탭과 화면의 판정이 같다', () => {
  it.each(cases)('%s', async (_, ctx, want) => {
    const tabs = tabsOf(ctx, '/costs')
    expect(tabs.map((t) => t.tab ?? t.label)).toEqual(want)
    // 어느 탭에서 불러도 같은 줄이다
    for (const t of tabs) {
      if (t.href.includes('?')) continue
      expect(tabsOf(ctx, t.href).map((x) => x.href)).toEqual(tabs.map((x) => x.href))
    }
    const shown = new Set(tabs.map((t) => t.href))
    for (const [href, open] of Object.entries(screens)) {
      expect([href, await opens(open(ctx))]).toEqual([href, shown.has(href)])
    }
    // 비교 탭과 그 하위 화면(팀별 1인당 비용) — 비교는 둘 중 하나, 팀별은 소프트웨어 판정
    expect(shown.has('/costs?tab=compare')).toBe(canSeeCostCompare(ctx))
    expect(await opens(getTeamCostFinance(ctx, { team: null, months: 3 }))).toBe(shown.has('/finance/renewals'))
  })

  it('비용 조회 권한이 없으면 탭도 화면도 없다(공개 설정만 연 일반 사용자)', async () => {
    const ctx = withVisibility(asUser('u-tabs-user'), { 'cost.dashSoftware': on, 'cost.dashHardware': on, 'cost.amount': on })
    expect(tabsOf(ctx, '/costs')).toEqual([])
    for (const open of Object.values(screens)) expect(await opens(open(ctx))).toBe(false)
  })

  it('일곱 화면과 팀별 1인당 비용 모두 사이드바의 비용·계약을 현재 위치로 표시한다', () => {
    const ctx = asSuper('u-tabs-super')
    const m = navMatches(ctx)
    for (const href of ['/costs', '/contracts', '/finance/renewals', '/finance/idle-seats', '/finance/hardware', '/finance/forecast', '/finance/team-cost']) {
      expect([href, m.find((x) => x.href === href)?.root]).toEqual([href, '/costs'])
    }
    expect(m.find((x) => x.href === '/finance/team-cost')?.trail?.slice(-2)).toEqual(['비용·계약', '팀별 1인당 소프트웨어 월간 비용'])
  })
})
