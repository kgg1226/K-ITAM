import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar, PeriodError } from '@/core/ui/filter-bar'
import { StatusFilter } from '@/core/ui/status-filter'
import { filterSentence, passes, pickMany, type QueryValue } from '@/core/domain/multi-filter'
import { DateInput } from '@/core/ui/date-input'
import { showDate, showDatesIn } from '@/core/ui/date'
import { orNotFound } from '@/core/http/page-guard'
import { PERIOD_MAX_MONTHS, RENEW_SOON_DAYS, dayClass, daysLeftText, kstToday, periodProblem } from '@/core/domain/day'
import { contractBarState, costParts, monthOf } from '../rules'
import { getCostSummary, listAccruals, listContracts, listRenewals } from '../service'
import type { ContractCycle } from '../dto'
import { ko } from '../locales/ko'
import { amount, rate, won } from '@/core/domain/money-view'
import { contractHref, importHref, softwareHref } from '@/core/ui/links'
import { canManageCost, canSeeField } from '@/core/domain/auth/policy'
import { notFound } from 'next/navigation'
import { canSeeCostCompare, fields } from '../visibility'
import DashSoftware from './dash-software'
import DashHardware from './dash-hardware'
import { CostFigures, CostGantt, type GanttRow } from './cost-info'
import { ScrollToNow } from '@/core/ui/scroll-to-now'

const PERIOD = /^\d{4}-(0[1-9]|1[0-2])$/
/**
 * 주기 버튼(03-decisions 13-9, R-36 · 13-217) — 연 결제 · 월 결제 · 일회성을 여럿 고른다(`cycle=ANNUAL&cycle=MONTHLY`). 한 계약은 주기가 하나라 OR 로 잠근다.
 * 예전 주소 `onetime=off`(일회성 제외)는 연 결제 · 월 결제로, `onetime=only` 는 일회성으로 읽는다
 */
type Query = { from?: string; to?: string; cycle?: QueryValue; onetime?: string; tab?: string; card?: string; sort?: string; team?: string }
const CYCLES: ContractCycle[] = ['ANNUAL', 'MONTHLY', 'ONETIME']

/** 'YYYY-MM' 에 n 달을 더한다. */
function addMonths(period: string, n: number): string {
  const [y, m] = period.split('-').map(Number)
  const t = (y! * 12 + (m! - 1)) + n
  return `${Math.floor(t / 12)}-${String((t % 12) + 1).padStart(2, '0')}`
}

/** 브라우저 탭 제목 — 탭(`?tab=compare`)마다 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export async function generateMetadata(props: { searchParams: Promise<Query> }) {
  return { title: (await props.searchParams).tab === 'compare' ? ko.costCompareTitle : ko.costMonthTitle }
}

export default async function CostDashboardPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/costs')
  const { locale } = await props.params
  // 더 보기(⋯) — 구매 정보 가져오기(`cost` 수정, 03-flows 14-2 · 리뷰 R-192). 두 탭 머리에 같게 둔다
  const more = canManageCost(ctx) ? [{ label: ko.purchaseImport.menu, href: importHref(locale, 'purchase') }] : undefined
  const q = await props.searchParams

  // 월별 비용(기본) · 비교(예전 대시보드의 소프트웨어 · 하드웨어 비용 카드, 13-186) 둘 다 비용·계약의 탭 한 줄의 탭이다(13-393 ② · 리뷰 R-336) —
  // 화면 안의 탭 줄은 두지 않는다. 비교는 주소 `?tab=compare` 그대로
  if (q.tab === 'compare') {
    // 탭 줄과 같은 판정(visibility.ts `canSeeCostCompare` — 소프트웨어 · 하드웨어 둘 중 하나)으로 직접 주소도 404 를 정한다(리뷰 477 참고).
    // 카드마다 공개 설정도 다시 본다
    if (!canSeeCostCompare(ctx)) notFound()
    return (
      <section className="costs">
        <Tabs items={tabs} current="/costs?tab=compare" locale={locale} />
        <PageHead title={ko.costCompareTitle} more={more} />
        <div className="costs__compare">
          {canSeeField(ctx, fields.dashSoftware) && <DashSoftware ctx={ctx} locale={locale} card={typeof q.card === 'string' ? q.card : undefined} sort={typeof q.sort === 'string' ? q.sort : undefined} team={typeof q.team === 'string' ? q.team : undefined} />}
          {canSeeField(ctx, fields.dashHardware) && <DashHardware ctx={ctx} locale={locale} />}
        </div>
      </section>
    )
  }

  // **기간 필터는 필수다.** 상한에 닿지 않게 기본 12달로 좁혀 연다 — step-4 4-C.
  const today = monthOf(kstToday())
  const from = q.from && PERIOD.test(q.from) ? q.from : addMonths(today, -5)
  const to = q.to && PERIOD.test(q.to) ? q.to : addMonths(today, 6)
  const picked = pickMany(q.cycle, CYCLES)
  const cycles: ContractCycle[] = picked.length > 0 ? picked
    : q.onetime === 'off' ? ['ANNUAL', 'MONTHLY'] : q.onetime === 'only' ? ['ONETIME'] : []


  /**
   * 기간 칸(screens/cost.md "기간 칸", 13-425 · 리뷰 R-382) — 종료 월이 시작 월보다 앞서거나 1,200개월을 넘으면 조회하지 않는다.
   * 탭 · 제목 · 필터 줄과 날짜 칸 아래 이유 한 줄만 그리고, 카드 · 막대 · 표는 그리지 않는다. 주기 버튼의 건수는 기본 기간으로 센다
   */
  const problem = periodProblem({ from, to }, { maxMonths: PERIOD_MAX_MONTHS })
  const periodBad = problem === 'reversed' || problem === 'tooLong' ? problem : null
  const filterBar = (countIn: (c: ContractCycle) => number) => (
    <FilterBar
      label={ko.costTitle}
      buttons={(
        <StatusFilter
          path={`/${locale}/costs`} param="cycle" selected={cycles} label={ko.cycleFilter}
          keep={{ from: q.from, to: q.to }}
          items={CYCLES.map((c) => ({ value: c, label: ko.contractCycle[c], count: countIn(c) }))}
        />
      )}
      keep={{ cycle: cycles }}
      picked={[from !== addMonths(today, -5), to !== addMonths(today, 6)].filter(Boolean).length}
    >
      <div>
        <label htmlFor="from">{ko.fieldFrom}</label>
        <DateInput id="from" name="from" month defaultValue={from} aria-describedby={periodBad ? 'period-err' : undefined} />
      </div>
      <div>
        <label htmlFor="to">{ko.fieldTo}</label>
        <DateInput id="to" name="to" month defaultValue={to} invalid={Boolean(periodBad)} aria-describedby={periodBad ? 'period-err' : undefined} />
      </div>
      {periodBad && <PeriodError id="period-err" problem={periodBad} month />}
    </FilterBar>
  )
  if (periodBad) {
    const base = await orNotFound(listAccruals(ctx, { from: addMonths(today, -5), to: addMonths(today, 6) }))
    const countIn = (cycle: ContractCycle) => new Set(base.filter((a) => !a.plan && a.cycle === cycle).map((a) => a.contractId)).size
    return (
      <section className="costs">
        <Tabs items={tabs} current="/costs" locale={locale} />
        <PageHead title={ko.costMonthTitle} more={more} />
        {filterBar(countIn)}
      </section>
    )
  }

  const [summary, renewals, accruals, contracts] = await orNotFound(Promise.all([
    getCostSummary(ctx, { from, to, cycles }),
    listRenewals(ctx, RENEW_SOON_DAYS),
    listAccruals(ctx, { from, to }),
    listContracts(ctx, {}),
  ]))

  // screens.md: 외화 계약은 적용 환율과 그 환율의 고시 일자를 함께 보여준다.
  const foreign = contracts.filter((c) => c.currency !== 'KRW')
  // screens.md: 규칙에서 벗어난 달을 드러낸다. 계약을 하나씩 열지 않아도 보이게.
  const offRule = accruals.filter((a) => a.offRule !== 'NONE')

  /**
   * **주기 버튼은 숫자 전체에 건다**(13-5 · 13-9). 계약별 순위에만 걸면 "월 얼마 쓰나" 를 읽을 때 일회성이 섞인 채로 남아,
   * 걸러 보는 뜻이 없어진다(screens.md). service 가 고른 주기로 월 환산 · 실제 지출을 함께 센다.
   */
  const months = summary.months
  const totalAccrued = months.reduce((a, m) => a + BigInt(m.accruedKrw), 0n)
  const totalPaid = months.reduce((a, m) => a + BigInt(m.paidKrw), 0n)
  const totalOnetime = months.reduce((a, m) => a + BigInt(m.onetimeKrw), 0n)

  /**
   * 고른 기간을 그대로 펼친다. service 는 **값이 있는 달만** 돌려주므로
   * 중간에 비용이 0 인 달이 있으면 축이 건너뛰어 그림과 기간이 어긋난다.
   */
  const byPeriod = new Map(months.map((m) => [m.period, m]))
  /**
   * 기록 시작 = 고른 기간에서 값이 처음 잡힌 달. 그 앞 달은 "기록 없음", 그 뒤로 값이 0 인 달은 "₩0"
   * (README pages-info-1212 "비용(월별 비용 탭)" · 13-233 — 기록이 없는 것과 0 인 것을 같은 모양으로 그리지 않는다).
   */
  const firstRecord = months.reduce<string | null>((min, m) => (min === null || m.period < min ? m.period : min), null)
  const monthState = (m: { period: string; paidKrw: string; accruedKrw: string }) =>
    firstRecord === null || m.period < firstRecord ? 'none'
      : BigInt(m.paidKrw) === 0n && BigInt(m.accruedKrw) === 0n ? 'zero' : 'bars'
  const filled: typeof months = []
  for (let cur = from; cur <= to; cur = addMonths(cur, 1)) {
    filled.push(
      byPeriod.get(cur) ?? { period: cur, paidKrw: '0', accruedKrw: '0', onetimeKrw: '0' },
    )
  }

  /**
   * 막대 높이를 맞출 기준. 그 달의 두 숫자 중 **큰 쪽**을 보고 전체 최대를 잡는다.
   *
   * `p > max ? p : a > max ? a : max` 로 쓰면 지출이 기준을 갱신할 때 같은 달의
   * 환산액을 보지 않고 넘어간다. 그래서 300배 차이가 같은 높이로 그려졌다.
   */
  const peak = months.reduce((max, m) => {
    const p = BigInt(m.paidKrw)
    const a = BigInt(m.accruedKrw)
    const bigger = p > a ? p : a
    return bigger > max ? bigger : max
  }, 1n)
  const pct = (v: string) => {
    const n = BigInt(v)
    if (n <= 0n) return 0
    // 기준을 잘못 잡아도 막대가 칸을 뚫고 나가지 않게 한 번 더 묶는다.
    return Math.min(100, Number((n * 100n) / peak))
  }

  // 계약별로 묶어 이 기간에 돈이 가장 많이 들어간 곳을 보여준다.
  // 단가 플랜에 덮인 달(13-122)은 세지 않고, 플랜 단가 줄(13-124)은 그 소프트웨어 상세로 간다 — 합계(`getCostSummary`)와 같은 읽기
  const byContract = new Map<string, { name: string; total: bigint; onetime: boolean; href: string }>()
  for (const a of accruals) {
    if (a.covered) continue
    if (!passes(cycles, 'or', (c) => a.cycle === c)) continue
    const got = byContract.get(a.contractId) ?? {
      name: a.contractName, total: 0n, onetime: a.cycle === 'ONETIME',
      href: a.plan && a.softwareId ? softwareHref(locale, a.softwareId) : contractHref(locale, a.contractId),
    }
    // 일부 대상 몫만 덮였으면 남은 몫을 센다(13-128) — 합계(`getCostSummary`)와 같은 읽기
    got.total += BigInt(a.countedKrw ?? a.amountKrw)
    byContract.set(a.contractId, got)
  }
  const ranked = [...byContract.entries()]
    .map(([id, v]) => ({ id, ...v }))
    .sort((a, b) => (b.total > a.total ? 1 : b.total < a.total ? -1 : 0))
    .slice(0, 15)
  const rankedTotal = ranked.reduce((a, r) => a + r.total, 0n)
  // 계약별 기간 막대의 줄 — 계약 기간 · 거래처 · 주기는 계약 목록에서(같은 권한). 플랜 단가 줄(13-124)은 기간이 없다.
  // 막대 색과 상태 글자는 갱신일까지 남은 날(13-414)
  const contractOf = new Map(contracts.map((c) => [c.id, c]))
  const day = kstToday()
  const termOf = (c: (typeof contracts)[number]): GanttRow['term'] => {
    const state = contractBarState(c, day)
    return {
      start: c.startDate, end: c.endDate, state,
      note: state === 'ended' ? (c.terminatedAt ? ko.terminated : ko.cfGanttEnded) : state === 'live' ? null : daysLeftText(ko.dayEvent.renew, c.renewDays),
      ...(state === 'urgent' && c.endDate < day ? { hint: ko.cfGanttAutoPast } : {}),
    }
  }
  const gantt: GanttRow[] = ranked.map((r) => {
    const c = contractOf.get(r.id)
    return {
      id: r.id, name: r.name, href: r.href, onetime: r.onetime, total: r.total,
      sub: c ? [c.vendor, ko.contractCycle[c.cycle]].filter(Boolean).join(' · ') : null,
      term: c ? termOf(c) : null,
    }
  })

  // 주기 버튼(13-9)의 건수 — 그 주기 하나만 골랐을 때 고른 기간에 월 환산이 있는 계약 수. 같은 기간 · 같은 권한의 `accruals` 에서 센다
  const contractsIn = (cycle: ContractCycle) => new Set(accruals.filter((a) => !a.plan && a.cycle === cycle).map((a) => a.contractId)).size
  // 관리용 월간 비용의 주기별 구성(리뷰 R-156) · 플랜 단가 줄의 합(리뷰 R-353 — 나머지로 세지 않는다). 계약별 순위와 같은 읽기(덮인 달 빼고 남은 몫, 고른 주기만)
  const { byCycle, planKrw } = costParts(accruals, cycles)
  const sentence = filterSentence([{ subject: ko.sentenceCycle, labels: cycles.map((c) => ko.contractCycle[c]), op: 'or' }], byContract.size)

  return (
    <section className="costs">
      <Tabs items={tabs} current="/costs" locale={locale} />
      <PageHead title={ko.costMonthTitle} more={more} />

      {/* 위 세 카드(인포그래픽형, 리뷰 R-156 · 시안 CostsInfo — 예전 요약 띠 13-63) — 고른 기간의 실제 지출 · 관리용 월간 비용 · 일회성 몫 합.
          관리용 월간 비용은 주기별 범주 막대, 일회성 몫은 관리용 월간 비용 가운데 비율. 필터 버튼(계약 수)과 기준이 달라 따로 둔다(13-117) */}
      <CostFigures paid={totalPaid} accrued={totalAccrued} onetime={totalOnetime} byCycle={byCycle} planKrw={planKrw} label={ko.costTotalsLabel} />

      {/*
        필터 줄(13-118) — 주기 버튼(13-9 · 13-217) 연 결제 · 월 결제 · 일회성과 기간 칸. "전체" 버튼이 없어 아무것도 고르지 않은 것이 전체이고, 고른 버튼을 다시 누르면 풀린다.
        한 계약은 주기가 하나라 OR 로 잠근다 — 연간 OR 월간 = 예전 "일회성 제외". 기간은 고르면 곧바로(S-1), 달 칸은 2026/11 꼴(9-5), 다 적고 Enter.
        720px 아래에서는 기간을 "거르기 n" 으로 접는다 — 기본 기간이 아니면 펼친 채
      */}
      {filterBar(contractsIn)}

      {/* 결과 문장(13-7) — 고른 주기와 그 기간에 월 환산이 있는 계약 수 */}
      {sentence && <p className="filter-sentence" aria-label={ko.filterOp.sentenceLabel}>{sentence}</p>}

      <section className="costs__block costs__block--card">
        <h2>{ko.byMonth}</h2>
        {months.length === 0 ? (
          <p className="empty">{ko.noCost}</p>
        ) : (
          // 표가 아니다 — 가로로 넘기는 칸이라는 뜻만 있다.
          <div className="scroll-x" role="region" aria-label={ko.byMonth} tabIndex={0}>
            <ul className="bars" role="list">
              {filled.map((m) => (
                <li key={m.period} className={m.period === today ? 'is-now' : undefined}>
                  {/* 기록 시작 전 달은 "기록 없음", 기록이 있는 0원 달은 "₩0"(README 화면별 판단) — 둘을 가른다 */}
                  {monthState(m) === 'none' ? <span className="bars__none">{ko.cfNoRecord}</span>
                    : monthState(m) === 'zero' ? <span className="bars__none bars__none--zero">{won('0')}</span> : (
                  <div className="bars__pair">
                    {/* 실제 지출과 월 환산을 나란히 세운다. 같은 색으로 쌓지 않는다. */}
                    <span
                      className={BigInt(m.paidKrw) > 0n ? 'bars__bar bars__bar--paid' : 'bars__bar bars__bar--zero'}
                      style={{ height: `${pct(m.paidKrw)}%` }}
                      title={`${ko.paidLabel} ${won(m.paidKrw)}`}
                    />
                    <span
                      className={BigInt(m.accruedKrw) > 0n ? 'bars__bar bars__bar--accrued' : 'bars__bar bars__bar--zero'}
                      style={{ height: `${pct(m.accruedKrw)}%` }}
                      title={`${ko.accruedLabel} ${won(m.accruedKrw)}`}
                    >
                      {BigInt(m.onetimeKrw) > 0n && (
                        <span
                          className="bars__onetime"
                          style={{
                            height: `${Number((BigInt(m.onetimeKrw) * 100n) / (BigInt(m.accruedKrw) || 1n))}%`,
                          }}
                        />
                      )}
                    </span>
                  </div>
                  )}
                  <span className="bars__label">{showDate(m.period)}</span>
                  {/* 막대는 그림이다 — 같은 값을 글자로(읽기 도구) */}
                  {monthState(m) === 'bars' && <span className="sr-only">{ko.cfMonthText(won(m.paidKrw), won(m.accruedKrw))}</span>}
                  {/* 환불이 커서 그 달 실지출이 음수면 0 인 달과 똑같이 보인다. */}
                  {BigInt(m.paidKrw) < 0n && (
                    <span className="bars__minus">{ko.refundMonth}</span>
                  )}
                </li>
              ))}
            </ul>
            {/* 좁아 가로로 밀 때 이번 달 칸에서 시작(리뷰 R-168, R-141 과 같은 방법) — 지원하지 않는 브라우저 대비 */}
            <ScrollToNow box=".scroll-x" now=".bars > li.is-now" />
          </div>
        )}
        <p className="costs__legend">
          <span className="costs__key costs__key--paid" />
          {ko.paidLabel}
          <span className="costs__key costs__key--accrued" />
          {ko.accruedLabel}
          <span className="costs__key costs__key--onetime" />
          {ko.onetimeLabel}
        </p>
      </section>

      <section className="costs__block costs__block--card">
        <h2>
          {ko.byContract}
          <span className="count">{ranked.length}</span>
        </h2>
        {ranked.length === 0 ? (
          <p className="empty">{ko.noCost}</p>
        ) : (
          // 계약별 기간 막대(시안 "계약별 월간 비용과 기간") — 금액 · 순서 · 링크는 예전 순위 그대로
          <CostGantt rows={gantt} from={from} to={to} label={ko.byContract} />
        )}
      </section>

      {foreign.length > 0 && (
        <section className="costs__block">
          <h2>
            {ko.fxApplied}
            <span className="count">{foreign.length}</span>
          </h2>
          <p className="form-help">{ko.fxAppliedHelp}</p>
          <ul className="costs__renew">
            {foreign.map((c) => (
              <li key={c.id}>
                <Link href={contractHref(locale, c.id)}>{c.name}</Link>
                <span className="num">
                  {amount(c.amount, c.currency)}
                </span>
                <span className="costs__renew-on">
                  × {c.fxRate ? rate(c.fxRate) : '—'}
                </span>
                {c.fxSource && <span className="form-help">{c.fxSource}</span>}
                <span className="tag tag--quiet">{c.fxAuto ? ko.fxAuto : ko.fxManual}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      {offRule.length > 0 && (
        <section className="costs__block">
          <h2>
            {ko.offRuleTitle}
            <span className="count">{offRule.length}</span>
          </h2>
          <p className="form-help">{ko.offRuleNote}</p>
          <ul className="costs__renew">
            {offRule.map((a) => (
              <li key={a.id}>
                <Link href={contractHref(locale, a.contractId)}>{a.contractName}</Link>
                <span className="costs__renew-on">{showDate(a.period)}</span>
                <span className="num">{won(a.amountKrw)}</span>
                <span className="tag tag--warn">{ko.offRule[a.offRule]}</span>
                {/* 메모는 저장값(ISO) 그대로 — 보일 때만 날짜를 yyyy/mm/dd 로(13-174 ④) */}
                {a.note && <span className="form-help">{showDatesIn(a.note)}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}

      {renewals.length > 0 && (
        <section className="costs__block">
          <h2>
            {ko.renewSoon}
            <span className="count">{renewals.length}</span>
          </h2>
          <ul className="costs__renew">
            {renewals.slice(0, 10).map((r) => (
              <li key={r.contractId}>
                <Link href={contractHref(locale, r.contractId)}>{r.name}</Link>
                <span className={`dday ${r.overdue ? 'd3' : dayClass(r.days)}`}>
                  {daysLeftText(ko.dayEvent.renew, r.days)}
                </span>
                <span className="costs__renew-on">{showDate(r.on)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </section>
  )
}
