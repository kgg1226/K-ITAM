import Link from 'next/link'
import { dayClass, daysLeftText } from '@/core/domain/day'
import { DaysLeftBare } from '@/core/ui/days-left'
import { showDate } from '@/core/ui/date'
import { won } from '@/core/domain/money-view'
import type { SeatSum } from '@/core/domain/seat'
import { accountListHref, softwareHref } from '@/core/ui/links'
import { RENEW_SOON_DAYS, seatCells, softwareMark, topShares } from '../rules'
import type { TargetCostDto } from '../dto'
import { ko } from '../locales/ko'

/**
 * 소프트웨어 현황 인포그래픽형(리뷰 R-154, 03-decisions 13-234, 시안 `pages-info-1212/SoftwareInfo`).
 * 위 세 카드(월간 비용 · 시트 사용 · 90일 안에 갱신)와 소프트웨어별 카드. 값은 예전 요약 띠 · 표와 같은 줄(`all` · `rows`)과 같은 숨김이다 —
 * 월간 비용이 숨김이면 금액 카드 · 갱신 카드 · 카드 아래 금액 줄을 통째로 뺀다(README 공통 판단 3).
 */

export type FigureRow = { id: string; name: string; seat: SeatSum; over: boolean }

/** 범주색 여섯(--c1 ~ --c6) — 금액 순 앞 여섯, 나머지는 --cg(design-system "차트") */
const TONES = ['c1', 'c2', 'c3', 'c4', 'c5', 'c6'] as const

export function SoftwareFigures({ rows, costs, showCost, seeSeats, monthly, diffText, costsHref, overHref, renewHref, overCount, overCurrent, renewCurrent }: {
  rows: FigureRow[]
  costs: Map<string, TargetCostDto>
  showCost: boolean
  seeSeats: boolean
  monthly: bigint
  diffText: string | null
  costsHref: string
  overHref: string
  renewHref: string
  overCount: number
  overCurrent?: boolean
  renewCurrent?: boolean
}) {
  const shares = topShares(rows.map((r) => ({ name: r.name, krw: BigInt(costs.get(r.id)?.monthlyKrw ?? '0') })))
  const limited = rows.flatMap((r) => (r.seat.kind === 'limited' ? [r.seat] : []))
  const seats = limited.reduce((a, x) => ({ used: a.used + x.used, total: a.total + x.total, free: a.free + x.free, over: a.over + x.over }), { used: 0, total: 0, free: 0, over: 0 })
  const renewing = rows
    .map((r) => ({ id: r.id, name: r.name, on: costs.get(r.id)?.renewOn ?? null, days: costs.get(r.id)?.renewDays ?? null }))
    .filter((r): r is { id: string; name: string; on: string; days: number } => r.on !== null && r.days !== null && r.days >= 0 && r.days <= RENEW_SOON_DAYS)
    .sort((a, b) => a.days - b.days)
  const first = renewing[0]
  return (
    <section className="sw-figures" aria-label={ko.cardsLabel}>
      {showCost && (
        <section className="info-card sw-card-month" aria-labelledby="sw-month">
          <h2 id="sw-month" className="sw-figures__title"><Link href={costsHref}>{ko.cardMonthly}</Link></h2>
          <p className="info-card__big tnum">{won(monthly)}</p>
          {shares.top.length === 0 ? (
            <p className="info-card__empty">{ko.infoMonthEmpty}</p>
          ) : (
            <>
              <div
                className="info-bar sw-bar" role="img"
                aria-label={ko.infoMonthBar([...shares.top.map((s) => `${s.name} ${won(s.krw)}`), ...(shares.rest.count > 0 ? [`${ko.infoRest(shares.rest.count)} ${won(shares.rest.krw)}`] : [])].join(', '))}
              >
                {shares.top.map((s, i) => <span key={s.name + i} className={`info-bar__seg sw-tone--${TONES[i]}`} style={{ flexGrow: Number(s.krw) }} />)}
                {shares.rest.count > 0 && <span className="info-bar__seg sw-tone--cg" style={{ flexGrow: Number(shares.rest.krw) }} />}
              </div>
              <ul className="sw-legend" aria-hidden="true">
                {shares.top.map((s, i) => (
                  <li key={s.name + i} title={s.name}><i className={`info-dot sw-tone--${TONES[i]}`} /><span className="sw-legend__name">{s.name}</span> <b className="tnum">{won(s.krw)}</b></li>
                ))}
                {shares.rest.count > 0 && <li><i className="info-dot sw-tone--cg" /><span className="sw-legend__name">{ko.infoRest(shares.rest.count)}</span> <b className="tnum">{won(shares.rest.krw)}</b></li>}
              </ul>
            </>
          )}
          {diffText && <p className="info-card__note">{diffText}</p>}
        </section>
      )}
      {seeSeats && (
        <section className="info-card sw-card-seats" aria-labelledby="sw-seats">
          <h2 id="sw-seats" className="sw-figures__title"><Link href={overHref} aria-current={overCurrent || undefined}>{ko.cardSeats}</Link></h2>
          {seats.total === 0 ? (
            <p className="info-card__empty">{ko.infoSeatsNone}</p>
          ) : (
            <>
              <p className="info-card__big tnum">{seats.used} <span className="sw-figures__unit">/ {seats.total}</span></p>
              <div className="sw-seatbar" role="img" aria-label={ko.infoSeatsBar(seats.used, seats.total, seats.over)}>
                <span className="sw-seatbar__used" style={{ flexGrow: Math.min(seats.used, seats.total) }} />
                {seats.free > 0 && <span className="sw-seatbar__free" style={{ flexGrow: seats.free }} />}
                {seats.over > 0 && <span className="sw-seatbar__over" style={{ flexGrow: seats.over }} />}
              </div>
              <p className="sw-figures__sub">
                {seats.over > 0
                  ? <>{ko.cardIdle(seats.free)} · <span className="is-bad">{ko.infoSeatsOver(overCount, seats.over)}</span></>
                  : ko.cardIdle(seats.free)}
              </p>
              <p className="info-card__note">{ko.infoSeatsBasis(limited.length)}</p>
            </>
          )}
        </section>
      )}
      {showCost && (
        <section className="info-card sw-card-renew" aria-labelledby="sw-renew">
          <h2 id="sw-renew" className="sw-figures__title"><Link href={renewHref} aria-current={renewCurrent || undefined}>{ko.cardRenew(RENEW_SOON_DAYS)}</Link></h2>
          <p className="info-card__big tnum">{renewing.length} <span className="sw-figures__unit">{ko.infoRenewUnit}</span></p>
          {first ? (
            <>
              <div className="sw-renewline" aria-hidden="true">
                <span className="sw-renewline__rule" />
                {renewing.map((r) => (
                  <span key={r.id} className="sw-renewline__dot" style={{ left: `${(r.days / RENEW_SOON_DAYS) * 100}%` }} title={`${r.name} · ${showDate(r.on)}`} />
                ))}
                <span className="sw-renewline__end sw-renewline__end--from">{ko.infoRenewToday}</span>
                <span className="sw-renewline__end sw-renewline__end--to">{ko.infoRenewEnd(RENEW_SOON_DAYS)}</span>
              </div>
              <p className="sw-figures__sub"><span className="tnum">{showDate(first.on)}</span> · {daysLeftText(ko.dayEvent.renew, first.days)}</p>
              <p className="info-card__note">{ko.infoRenewFirst(first.name)}</p>
            </>
          ) : (
            <p className="info-card__empty">{ko.infoRenewNone(RENEW_SOON_DAYS)}</p>
          )}
        </section>
      )}
    </section>
  )
}

export type CardRow = {
  id: string
  name: string
  typeText: string
  planText: string
  seat: SeatSum
  assignHref?: string
  assignOpen?: boolean
  addHref?: string
}

/** 소프트웨어 카드 — 이름 · 종류 · 플랜, 시트 격자(칸 하나 = 시트 하나, 넘긴 시트는 붉은 칸), 월간 비용 · 갱신일 */
export function SoftwareCards({ rows, costs, showCost, locale }: { rows: CardRow[]; costs: Map<string, TargetCostDto>; showCost: boolean; locale: string }) {
  return (
    <ul className="sw-cards" aria-label={ko.cardsListLabel}>
      {rows.map((s) => {
        const c = costs.get(s.id)
        const sum = s.seat
        const over = sum.kind === 'limited' && sum.over > 0
        return (
          <li key={s.id} className={`sw-card${s.assignOpen ? ' is-current' : ''}`}>
            <div className="sw-card__head">
              <span className="software__mark" aria-hidden="true">{softwareMark(s.name)}</span>
              <div className="sw-card__name">
                <Link href={softwareHref(locale, s.id)} title={s.name}>{s.name}</Link>
                <p>{s.typeText} · {s.planText}</p>
              </div>
              {over && s.addHref ? (
                <Link className="sw-card__act" href={s.addHref}>{ko.cardSeatAdd}</Link>
              ) : s.assignHref ? (
                <Link className={`sw-card__act${s.assignOpen ? ' is-on' : ''}`} href={s.assignHref} scroll={false} aria-expanded={s.assignOpen}>{ko.assignOpen}</Link>
              ) : null}
            </div>
            <div className="sw-card__seats">
              {sum.kind === 'limited' ? (
                <>
                  <p className="sw-card__big tnum">
                    <Link className={over ? 'is-bad' : undefined} href={accountListHref(locale, { softwareId: s.id, view: 'all' })}>{sum.used}</Link>
                    <span className="sw-figures__unit"> / {sum.total}</span>
                  </p>
                  <SeatGrid used={sum.used} total={sum.total} />
                  <p className={`sw-card__note${over ? ' is-bad' : ''}`}>{over ? ko.cardOver(sum.over) : ko.cardIdle(sum.free)}</p>
                </>
              ) : sum.kind === 'unlimited' ? (
                <>
                  <p className="sw-card__big tnum">
                    <Link href={accountListHref(locale, { softwareId: s.id, view: 'all' })}>{sum.members}</Link>
                    <span className="sw-figures__unit"> / {ko.seatUnlimited}</span>
                  </p>
                  <p className="sw-card__note">{ko.cardNoCap}</p>
                </>
              ) : (
                <p className="sw-card__big">—</p>
              )}
            </div>
            {showCost && (
              <dl className="sw-card__foot">
                <div>
                  <dt>{ko.colMonthly}</dt>
                  <dd className="tnum">{c?.monthlyKrw ? won(c.monthlyKrw) : '—'}{c?.terminatedOn && <span className="tag tag--warn">{ko.terminated} {showDate(c.terminatedOn)}</span>}</dd>
                </div>
                <div>
                  <dt>{ko.colRenew}</dt>
                  <dd>
                    <span className="tnum">{showDate(c?.renewOn)}</span>
                    {c?.renewDays !== null && c?.renewDays !== undefined && (
                      <span className={`dday ${dayClass(c.renewDays)}`}> <DaysLeftBare event={ko.dayEvent.renew} days={c.renewDays} /></span>
                    )}
                  </dd>
                </div>
              </dl>
            )}
          </li>
        )
      })}
    </ul>
  )
}

function SeatGrid({ used, total }: { used: number; total: number }) {
  const g = seatCells(used, total)
  return (
    <>
      <div className="sw-grid" role="img" aria-label={ko.cardGridLabel(used, total, Math.max(0, used - total))}>
        {Array.from({ length: g.used }, (_, i) => <span key={`u${i}`} className="is-used" />)}
        {Array.from({ length: g.free }, (_, i) => <span key={`f${i}`} />)}
        {Array.from({ length: g.over }, (_, i) => <span key={`o${i}`} className="is-over" />)}
      </div>
      {g.unit > 1 && <p className="info-card__note">{ko.cardCellUnit(g.unit)}</p>}
    </>
  )
}
