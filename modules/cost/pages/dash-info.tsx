import { SeatGauge } from '@/core/ui/seat-gauge'
import Link from 'next/link'
import { RENEW_SOON_DAYS } from '@/core/domain/day'
import { amount, changeText, countText, won } from '@/core/domain/money-view'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { contractListHref, financeForecastHref, financeIdleSeatsHref, financeRenewalsHref } from '@/core/ui/links'
import { getCloudEstimateLine, getFinanceOverview, getForecastFinance, getIdleSeatsFinance, getRenewalsFinance, getSoftwareFigures, listRenewals } from '../service'
import type { FinanceOverviewDto, ForecastFinanceDto, IdleSeatsFinanceDto, RenewalsFinanceDto, SoftwareFiguresDto } from '../dto'
import { partPercents } from '../rules'
import { dashInfoCardsOf } from '../visibility'
import { ko } from '../locales/ko'
import { cloudText } from '@/core/locales/ko'

const t = ko.info

/**
 * 대시보드 인포그래픽 카드 넷 — 월간 비용 · 시트 사용 · 내년 예상 비용 · 갱신 일정(03-decisions 13-226, 기준 그림 `mockup/dashboard-info-1210/`).
 * 예전 카드 줄(13-102)의 소프트웨어 월 환산 · 연 비용 · 계약 갱신을 이 카드로 옮겼다 — **값 · 공개 범위 · 누르면 가는 목록은 그대로**이고 형태만 바뀐다.
 * - 월간 비용: `cost.dashSoftware` 가 보일 때(예전 월 환산 카드와 같은 판정). 최근 12개월 막대 · 구성 막대는 재무 개요와 같은 값이라 `cost` 조회까지.
 *   전월 대비는 비율만, "연 환산" 은 그리지 않는다(근거 없음) — 소프트웨어 연 비용을 보조 줄에(디자인 회신 2026/12/10, 기획 확인).
 * - 시트 사용 · 내년 예상 · 갱신 일정: 재무 상세와 같은 판정(`cost` 조회 + `cost.dashSoftware`). 금액은 `cost.amount` 가 숨김이면 서버가 싣지 않는다.
 * 그래프마다 같은 값을 `aria-label` 로 준다. 값이 적을 때(0건 · ₩0 · 한 달)는 빈 그래프 대신 한 줄(시안 InfographicEmpty).
 */
export default async function DashInfo({ ctx, locale }: PanelProps) {
  const cards = dashInfoCardsOf(ctx)
  if (cards.length === 0) return null
  const seeFinance = cards.includes('seats')
  const [figures, overview, idle, forecast, renew, soon, cloud] = await Promise.all([
    getSoftwareFigures(ctx),
    seeFinance ? getFinanceOverview(ctx) : Promise.resolve(null),
    seeFinance ? getIdleSeatsFinance(ctx, { months: 3 }) : Promise.resolve(null),
    seeFinance ? getForecastFinance(ctx) : Promise.resolve(null),
    seeFinance ? getRenewalsFinance(ctx, { range: 12, currency: 'all' }) : Promise.resolve(null),
    seeFinance ? listRenewals(ctx, RENEW_SOON_DAYS) : Promise.resolve(null),
    // 이번 달 클라우드 추정액(03-flows 38) — 큰 숫자에 섞지 않고 보조 줄 아래 회색 한 줄
    getCloudEstimateLine(ctx),
  ])
  return (
    <>
      <MonthCard f={figures} trend={overview?.trend ?? null} href={`/${locale}/costs`} cloud={cloud} cloudHref={`${contractListHref(locale)}?cycle=MONTHLY`} />
      {idle && <SeatCard x={idle} href={financeIdleSeatsHref(locale)} />}
      {forecast && <ForecastCard x={forecast} href={financeForecastHref(locale)} />}
      {renew && soon && <RenewCard x={renew} soon={soon.length} past={soon.filter((r) => r.days < 0).length} href={financeRenewalsHref(locale)} listHref={`${contractListHref(locale)}?state=renew`} />}
    </>
  )
}

/** 만 원 단위 글(막대 위 숫자, 시안 "단위 만 원") — "1,518" */
function man(krw: string): string {
  return countText(Math.round(Number(krw) / 10_000))
}

function MonthCard({ f, trend, href, cloud, cloudHref }: {
  f: SoftwareFiguresDto; trend: FinanceOverviewDto['trend']; href: string
  /** 이번 달 클라우드 추정액(통화마다) — 비면 줄 없음 */
  cloud: { amount: string; currency: string }[]; cloudHref: string
}) {
  const points = trend?.points ?? []
  const last = points[points.length - 1]
  // 큰 금액 — 추이가 있으면 그 이번 달 합(소프트웨어 + 하드웨어 감가상각), 없으면 소프트웨어 월간 비용(예전 카드와 같은 값)
  const total = last?.krw ?? f.monthKrw
  const sw = trend?.parts.software ?? null
  const hw = trend?.parts.hardware ?? null
  const sum = Number(sw ?? 0) + Number(hw ?? 0)
  // 비율은 재무 개요 "이번 달 구성" 과 같은 계산(partPercents — 소수 첫째 자리 내림, 리뷰 R-142)
  const pct = sw !== null && hw !== null ? partPercents(sw, hw) : null
  const max = Math.max(...points.map((p) => Number(p.krw)), 0)
  return (
    <section className="info-card info-card--month" aria-labelledby="info-month">
      <header className="info-card__head">
        <h2 id="info-month" className="info-card__title"><Link href={href}>{t.monthTitle}</Link></h2>
        <p className="info-card__note">{hw !== null ? t.monthNoteBoth : t.monthNoteSoftware} · {ko.dash.basis(showDate(f.period))}</p>
      </header>
      <div className="info-month__top">
        <p className="info-card__big tnum">{won(total)}</p>
        <p className="info-month__sub">
          {trend && <>{t.monthDiff} <b className="tnum">{trend.monthPct === null ? '—' : changeText(trend.monthPct)}</b> · </>}
          {t.yearLine} <b className="tnum">{won(f.yearKrw)}</b>
        </p>
        {/* "클라우드 사용료 $903.22 · €120.00 [추정]" — 원래 통화, 태그는 줄 끝 하나(디자인 회신 2026-12-23, 계약 상세와 같은 태그) */}
        {cloud.length > 0 && (
          <p className="info-month__cloud">
            <Link href={cloudHref}>
              {cloudText.estimateLine}{' '}
              <span className="tnum">{cloud.map((x) => amount(x.amount, x.currency)).join(' · ')}</span>
            </Link>{' '}
            <span className="tag tag--quiet" title={cloudText.billEstimateTitle}>{cloudText.billEstimate}</span>
          </p>
        )}
      </div>
      {sw !== null && hw !== null && pct && sum > 0 && (
        <div className="info-month__parts">
          <div className="info-bar" role="img" aria-label={t.partsLabel(`${pct.software}%`, `${pct.hardware}%`)}>
            <span className="info-bar__seg info-bar__seg--1" style={{ flexGrow: Number(sw) }} />
            <span className="info-bar__seg info-bar__seg--2" style={{ flexGrow: Number(hw) }} />
          </div>
          <div className="info-month__legend">
            <span><i className="info-dot info-bar__seg--1" aria-hidden />{t.partSoftware} <b className="tnum">{won(sw)}</b> · {pct.software}%</span>
            <span><i className="info-dot info-bar__seg--2" aria-hidden />{t.partHardware} <b className="tnum">{won(hw)}</b> · {pct.hardware}%</span>
          </div>
        </div>
      )}
      {trend && (points.length < 2 ? (
        <p className="info-card__empty">{t.trendOne}</p>
      ) : max === 0 ? (
        <p className="info-card__empty info-card__empty--chart">{t.trendNone}</p>
      ) : (
        <div className="info-month__trend">
          <p className="info-card__note">{t.trendNote}</p>
          <div
            className="info-cols"
            role="img"
            aria-label={points.map((p) => `${showDate(p.period)} ${won(p.krw)}`).join(', ')}
            style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}
          >
            {points.map((p, i) => (
              // 열 전체가 마우스를 올릴 자리 — 막대보다 넓다(dataviz 안내 "hit targets bigger than the mark"). 좁은 화면은 막대 위 숫자를 숨기므로 이 설명이 값을 준다
              <div key={p.period} className={`info-cols__col${i === points.length - 1 ? ' is-now' : ''}`} title={`${showDate(p.period)} ${won(p.krw)}`}>
                <span className="info-cols__val tnum" aria-hidden>{man(p.krw)}</span>
                <span className="info-cols__bar" style={{ height: `${max > 0 ? Math.max(2, (Number(p.krw) / max) * 120) : 2}px` }} />
              </div>
            ))}
          </div>
          <div className="info-cols__axis" aria-hidden style={{ gridTemplateColumns: `repeat(${points.length}, minmax(0, 1fr))` }}>
            {points.map((p) => <span key={p.period}>{t.monthName(Number(p.period.slice(5, 7)))}</span>)}
          </div>
        </div>
      ))}
    </section>
  )
}

function SeatCard({ x, href }: { x: IdleSeatsFinanceDto; href: string }) {
  const capped = x.plans.filter((p) => p.cap !== null)
  const open = x.plans.filter((p) => p.cap === null)
  const paid = capped.reduce((s, p) => s + p.cap!, 0)
  const used = capped.reduce((s, p) => s + Math.min(p.used, p.cap!), 0)
  const idle = capped.reduce((s, p) => s + p.idle, 0)
  const rows = (x.now?.rows ?? []).slice(0, 3)
  const rest = (x.now?.rows ?? []).slice(3)
  const widest = Math.max(...(x.now?.rows ?? []).map((r) => r.idle), 1)
  return (
    <section className="info-card info-card--seats" aria-labelledby="info-seats">
      <header className="info-card__head">
        <h2 id="info-seats" className="info-card__title"><Link href={href}>{t.seatTitle}</Link></h2>
        <p className="info-card__note">{t.seatPaid(paid)}</p>
      </header>
      {paid === 0 ? (
        <p className="info-card__empty">{t.seatNone}</p>
      ) : (
        // 게이지 하나(03-decisions 13-251 보충 — 카드 폭 전체 · 8px, 사용률 구간 색). 위 숫자 · 아래 미사용 비용은 그대로
        <div className="info-seats__top">
          <p className="info-seats__nums">{t.seatUsed} <b className="info-seats__big tnum">{used}</b> · {t.seatIdle} <b className={`info-seats__big tnum${idle > 0 ? ' is-idle' : ''}`}>{idle}</b></p>
          <SeatGauge used={used} total={paid} thick label={t.seatGridLabel(used, idle)} />
          {x.now && <p className="info-seats__cost">{t.seatIdleCost} <b className="tnum">{won(x.now.krw)}</b></p>}
          {open.length > 0 && <p className="info-card__note">{t.seatOpen(open.length, open.reduce((s, p) => s + p.used, 0))}</p>}
        </div>
      )}
      {paid > 0 && (rows.length === 0 ? (
        <p className="info-card__empty">{t.seatNoIdle}</p>
      ) : (
        <div className="info-seats__plans">
          <p className="info-card__note">{t.seatPlansNote}</p>
          <ul className="info-hbars">
            {rows.map((r) => (
              <li key={r.planId}>
                <span className="info-hbars__name">{r.label}</span>
                <span className="info-hbars__track" aria-hidden><span style={{ width: `${(r.idle / widest) * 100}%` }} /></span>
                <span className="info-hbars__n tnum">{t.seats(r.idle)}</span>
                <span className="info-hbars__krw tnum">{r.krw === null ? '—' : won(r.krw)}</span>
              </li>
            ))}
            {rest.length > 0 && (
              <li>
                <span className="info-hbars__name">{t.seatRest(rest.length)}</span>
                <span className="info-hbars__track" aria-hidden />
                <span className="info-hbars__n tnum">{t.seats(rest.reduce((s, r) => s + r.idle, 0))}</span>
                <span className="info-hbars__krw tnum" />
              </li>
            )}
          </ul>
        </div>
      ))}
    </section>
  )
}

function ForecastCard({ x, href }: { x: ForecastFinanceDto; href: string }) {
  const counts = (['CHAIN', 'COMPANY', 'CPI'] as const).map((s) => ({ s, n: x.rows.filter((r) => r.source === s || (s === 'CHAIN' && r.source === 'ADMIN')).length }))
  const thisYear = Number(x.thisYearKrw ?? 0)
  const nextYear = Number(x.nextYearKrw ?? 0)
  const widest = Math.max(thisYear, nextYear, 1)
  return (
    <section className="info-card info-card--forecast" aria-labelledby="info-forecast">
      <header className="info-card__head">
        <h2 id="info-forecast" className="info-card__title"><Link href={href}>{t.forecastTitle}</Link></h2>
        <p className="info-card__note">{t.forecastYear(x.year)}</p>
      </header>
      {x.nextYearKrw !== undefined && (
        <p className="info-card__big tnum">
          {won(x.nextYearKrw)} {x.pct !== undefined && x.pct !== null && <span className="info-forecast__pct">{changeText(x.pct)}</span>}
        </p>
      )}
      {x.thisYearKrw !== undefined && x.nextYearKrw !== undefined && nextYear === 0 && (
        <p className="info-card__empty info-card__empty--chart info-card__empty--short">{t.forecastNone}</p>
      )}
      {x.thisYearKrw !== undefined && x.nextYearKrw !== undefined && nextYear > 0 && (
        <div className="info-forecast__bars" role="img" aria-label={t.forecastLabel(x.year - 1, won(x.thisYearKrw), x.year, won(x.nextYearKrw))}>
          <p className="info-forecast__row"><span>{t.forecastYearName(x.year - 1)}</span><b className="tnum">{won(x.thisYearKrw)}</b></p>
          <span className="info-forecast__bar info-bar__seg--2" style={{ width: `${(thisYear / widest) * 100}%` }} />
          <p className="info-forecast__row"><span>{t.forecastYearNext(x.year)}</span><b className="tnum">{won(x.nextYearKrw)}</b></p>
          <span className="info-forecast__bar info-bar__seg--1" style={{ width: `${(nextYear / widest) * 100}%` }} />
        </div>
      )}
      {counts.every((c) => c.n === 0) ? (
        // 근거가 없을 때는 짧은 명사구(13-247, R-182) — 13px --tx3
        <p className="info-card__empty info-card__empty--short-note">{t.forecastNoBasis}</p>
      ) : (
        <dl className="info-forecast__basis">
          <dt className="info-card__note">{t.forecastBasis}</dt>
          {counts.map((c) => (
            <div key={c.s}><dd>{t.forecastSource[c.s]}</dd><dd className="tnum">{t.softwareCount(c.n)}</dd></div>
          ))}
        </dl>
      )}
    </section>
  )
}

function RenewCard({ x, soon, past, href, listHref }: { x: RenewalsFinanceDto; soon: number; past: number; href: string; listHref: string }) {
  const months = x.months.map((m) => m.period)
  const first = months[0]
  const at = (on: string) => {
    const i = months.indexOf(on.slice(0, 7))
    const day = Number(on.slice(8, 10))
    return ((Math.max(0, i) + (day - 1) / 31) / Math.max(1, months.length)) * 100
  }
  // 목록은 여섯 건까지, 타임라인 점은 앞으로 12개월의 갱신 전부(리뷰 176 확인 중 찾음)
  const items = x.rows.slice(0, 6)
  return (
    <section className="info-card info-card--renew" aria-labelledby="info-renew">
      <header className="info-card__head">
        <h2 id="info-renew" className="info-card__title"><Link href={href}>{t.renewTitle}</Link></h2>
        <p className="info-card__note">
          {t.renewCount(x.rows.length)}{x.totalKrw !== undefined && <> · <span className="tnum">{won(x.totalKrw)}</span></>}
          {' · '}<Link href={listHref}>{ko.dash.cardRenewSoon(RENEW_SOON_DAYS, soon - past)}</Link>
          {past > 0 && <> · <span className="info-renew__past">{ko.dash.cardRenewPast(past)}</span></>}
        </p>
      </header>
      {items.length === 0 ? (
        <p className="info-card__empty">{t.renewNone}</p>
      ) : (
        <ol className="info-renew__list">
          {items.map((r) => (
            <li key={r.contractId}>
              <b>{r.name}</b>{r.krw !== undefined && <> <span className="tnum">{won(r.krw)}</span></>}
              <span className="info-card__note"> {showDate(r.on)}</span>
            </li>
          ))}
        </ol>
      )}
      {first && (
        <div className="info-line" aria-hidden>
          <span className="info-line__rule" />
          {x.rows.map((r) => (
            <span
              key={r.contractId}
              className="info-line__dot"
              style={{ left: `${at(r.on)}%` }}
              title={[r.name, showDate(r.on), ...(r.krw !== undefined ? [won(r.krw)] : [])].join(' · ')}
            />
          ))}
          <div className="info-line__axis" style={{ gridTemplateColumns: `repeat(${months.length}, minmax(0, 1fr))` }}>
            {months.map((m) => <span key={m}>{t.monthName(Number(m.slice(5, 7)))}</span>)}
          </div>
        </div>
      )}
    </section>
  )
}
