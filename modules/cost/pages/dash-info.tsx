import { SeatGauge } from '@/core/ui/seat-gauge'
import Link from 'next/link'
import { RENEW_SOON_DAYS } from '@/core/domain/day'
import { changeText, won } from '@/core/domain/money-view'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { contractListHref, financeForecastHref, financeIdleSeatsHref, financeRenewalsHref } from '@/core/ui/links'
import { getForecastFinance, getIdleSeatsFinance, getRenewalsFinance, listRenewals } from '../service'
import type { ForecastFinanceDto, IdleSeatsFinanceDto, RenewalsFinanceDto } from '../dto'
import { dashInfoCardsOf } from '../visibility'
import { ko } from '../locales/ko'

const t = ko.info

/**
 * 대시보드 인포그래픽 카드 셋 — 시트 사용 · 내년 예상 비용 · 갱신 일정(03-decisions 13-226 · 13-393 ①, 기준 그림 `mockup/dashboard-cost-1230/`).
 * 월간 비용 카드는 하드웨어 자산 카드보다 앞에 오도록 따로 그린다(`dash-month-cost`, order 5). 예전 카드 줄(13-102)의 연 비용 · 계약 갱신을 이 카드로 옮겼다 —
 * **값 · 공개 범위 · 누르면 가는 목록은 그대로**이고 형태만 바뀐다. 재무 상세와 같은 판정(`cost` 조회 + `cost.dashSoftware`). 금액은 `cost.amount` 가
 * 숨김이면 서버가 싣지 않는다. 내년 예상 비용은 `cost.forecast` 가 숨김이면 카드를 그리지 않고 요청도 하지 않는다(리뷰 R-432). 그래프마다 같은 값을 `aria-label` 로 준다. 값이 적을 때(0건 · ₩0)는 빈 그래프 대신 한 줄(시안 InfographicEmpty).
 */
export default async function DashInfo({ ctx, locale, starting }: PanelProps) {
  const cards = dashInfoCardsOf(ctx)
  if (!cards.includes('seats')) return null
  const [idle, forecast, renew, soon] = await Promise.all([
    getIdleSeatsFinance(ctx, { months: 3 }),
    cards.includes('forecast') ? getForecastFinance(ctx) : null,
    getRenewalsFinance(ctx, { range: 12, currency: 'all' }),
    listRenewals(ctx, RENEW_SOON_DAYS),
  ])
  // 시작 순서가 보이는 동안 빈 상태 글만 보일 카드는 그리지 않는다(리뷰 R-342) — 판정은 카드마다
  return (
    <>
      {!(starting && seatEmpty(idle)) && <SeatCard x={idle} href={financeIdleSeatsHref(locale)} />}
      {forecast && !(starting && forecastEmpty(forecast)) && <ForecastCard x={forecast} href={financeForecastHref(locale)} />}
      {!(starting && renew.rows.length === 0) && (
        <RenewCard x={renew} soon={soon.length} past={soon.filter((r) => r.days < 0).length} href={financeRenewalsHref(locale)} listHref={`${contractListHref(locale)}?state=renew`} />
      )}
    </>
  )
}

/** 시트 사용 카드가 "상한이 있는 유료 플랜이 없습니다." 만 그리는가 */
function seatEmpty(x: IdleSeatsFinanceDto): boolean {
  return x.plans.every((p) => p.cap === null || p.cap === 0)
}

/** 내년 예상 비용 카드가 빈 상태 글("예상할 비용이 없습니다." · "인상률 미입력")만 그리는가 */
function forecastEmpty(x: ForecastFinanceDto): boolean {
  return Number(x.nextYearKrw ?? 0) === 0 && x.rows.length === 0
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
          {/* 0 이면 채움을 그리지 않는다 — 최소 너비 2px 가 값이 있는 것처럼 보였다(리뷰 R-424). 줄 높이는 빈 칸으로 유지 */}
          <span className={thisYear > 0 ? 'info-forecast__bar info-bar__seg--2' : 'info-forecast__bar info-forecast__bar--zero'} style={{ width: `${(thisYear / widest) * 100}%` }} />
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
