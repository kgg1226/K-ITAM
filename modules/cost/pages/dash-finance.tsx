import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { changeText, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { financeHardwareHref, financeIdleSeatsHref, financeRenewalsHref } from '@/core/ui/links'
import { percentOf } from '../rules'
import { getFinanceOverview } from '../service'
import type { FinanceOverviewDto } from '../dto'
import { ko } from '../locales/ko'

const f = ko.fin

/** 증감률 글 — 부호를 늘 붙인다(색만으로 가르지 않는다, 표기는 money-view). 견줄 수 없으면 "—" */
function pctText(p: number | null): string {
  return p === null ? f.none : changeText(p)
}

function Pct({ p }: { p: number | null }) {
  const tone = p === null || p === 0 ? '' : p > 0 ? ' fin__pct--up' : ' fin__pct--down'
  return <span className={`fin__pct${tone}`}>{pctText(p)}</span>
}

/** 꺾은선의 그림 크기(viewBox) — 글자 크기가 바뀌지 않게 좁은 폭에서는 칸 안에서 가로로 민다 */
const W = 960
const H = 200
const PAD_TOP = 34
const PAD_BOTTOM = 10

/**
 * 대시보드 재무 개요(screens "대시보드" 재무 개요, 03-flows 13 "재무 개요와 상세", 03-decisions 13-185 · 13-182 · 13-187, 리뷰 R-98 · R-99,
 * 기준 시안 `docs/design/mockup/finance-1204/Finance-Overview`). slot 이 `cost` 조회 권한과 `cost.dashSoftware` · `cost.dashHardware` 가운데
 * 하나를 보고 부른다. 아직 셀 수 없는 줄(내년 예상 — R-101)은 그리지 않는다. 줄 이름이 상세로 가는 링크다(하드웨어 R-99, 갱신 예정 · 미사용 좌석 R-100).
 */
export default async function DashFinance({ ctx, locale }: PanelProps) {
  const o = await getFinanceOverview(ctx)
  if (!o.trend && !o.renewals && !o.idle && !o.hardware) return null
  return (
    <section className="fin" aria-labelledby="fin-title">
      {/* 그린 줄 셋 모두 상세가 있다(R-99 · R-100) — 머리 오른쪽 안내(screens 재무 개요). 내년 예상(R-101)은 아직 그리지 않는다 */}
      <div className="fin__top">
        <h2 id="fin-title" className="fin__title">{f.title}</h2>
        <p className="fin__hint">{f.clickHint}</p>
      </div>
      {o.trend && <Trend t={o.trend} />}
      <table className="fin__lines" aria-labelledby="fin-title">
        <thead>
          <tr>
            <th scope="col">{f.cols.item}</th>
            <th scope="col" className="num">{f.cols.amount}</th>
            <th scope="col">{f.cols.parts}</th>
          </tr>
        </thead>
        <tbody>
          {o.renewals && <RenewLine r={o.renewals} href={financeRenewalsHref(locale)} />}
          {o.idle && <IdleLine x={o.idle} href={financeIdleSeatsHref(locale)} />}
          {o.hardware && <HardwareLine h={o.hardware} href={financeHardwareHref(locale)} />}
        </tbody>
      </table>
    </section>
  )
}

function Trend({ t }: { t: NonNullable<FinanceOverviewDto['trend']> }) {
  const pts = t.points.map((p) => BigInt(p.krw))
  const max = pts.reduce((m, v) => (v > m ? v : m), 0n)
  const min = pts.reduce((m, v) => (v < m ? v : m), max)
  // 위아래로 여유를 둔다 — 값이 모두 같으면 가운데 한 줄
  const span = max - min
  const y = (v: bigint) => {
    if (span === 0n) return (PAD_TOP + H - PAD_BOTTOM) / 2
    return PAD_TOP + (H - PAD_TOP - PAD_BOTTOM) * (1 - Number(((v - min) * 1000n) / span) / 1000)
  }
  const n = t.points.length
  const x = (i: number) => ((i + 0.5) / n) * W
  const line = t.points.map((_, i) => `${x(i).toFixed(1)},${y(pts[i]!).toFixed(1)}`).join(' ')
  const area = `${x(0).toFixed(1)},${H} ${line} ${x(n - 1).toFixed(1)},${H}`
  const last = t.points[n - 1]!
  const first = t.points[0]!
  return (
    <div className="fin__trend">
      <div className="fin__head">
        <h3 className="fin__sub">{f.trendTitle}</h3>
        <span>{showDate(last.period)} <b>{won(last.krw)}</b></span>
        <span>{f.monthPct} <Pct p={t.monthPct} /></span>
        {n > 1 && <span>{f.firstPct(showDate(first.period))} <Pct p={t.firstPct} /></span>}
      </div>
      {/* 좁은 화면에서는 이 칸 안에서만 가로로 민다 — 키보드로도 밀 수 있게 초점을 받는다(Modern Web Guidance responsive-table) */}
      <div className="fin__chart" role="region" aria-label={f.trendTitle} tabIndex={0}>
        <svg viewBox={`0 0 ${W} ${H}`} className="fin__svg" role="img"
          aria-label={f.chartLabel(showDate(first.period), showDate(last.period), won(last.krw))}>
          <polygon points={area} className="fin__area" />
          <polyline points={line} className="fin__line" />
          {t.points.map((p, i) => (
            <g key={p.period}>
              <circle cx={x(i)} cy={y(pts[i]!)} r={i === n - 1 ? 5 : 3.5} className={i === n - 1 ? 'fin__dot fin__dot--now' : 'fin__dot'} />
              <text x={x(i)} y={y(pts[i]!) - 10} textAnchor="middle" className={i === n - 1 ? 'fin__val fin__val--now' : 'fin__val'}>{won(p.krw)}</text>
            </g>
          ))}
        </svg>
        {/* 달과 전월 대비 — 글로 적는다(부호 · "기준"). 점과 같은 열에 둔다 */}
        <ol className="fin__months" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
          {t.points.map((p, i) => (
            <li key={p.period}>
              <span className="fin__month">{showDate(p.period)}</span>
              {i === 0 ? <span className="fin__pct">{f.base}</span> : <Pct p={p.pct} />}
            </li>
          ))}
        </ol>
      </div>
      <Parts period={last.period} parts={t.parts} />
      <p className="fin__note">{f.trendNote} {f.pctLegend}</p>
    </div>
  )
}

/**
 * 이번 달 구성 막대(screens 재무 개요 "이번 달 구성", 리뷰 R-99) — 소프트웨어 월 환산 · 하드웨어 월 감가상각, 금액과 %. 보이는 몫이 하나뿐이면
 * 막대를 그리지 않는다(가를 것이 없다). 칸 안 글이 잘려도 같은 글을 막대 아래 범례에 적는다 — 색만으로 가르지 않는다(리뷰 143 과 같은 길).
 */
function Parts({ period, parts }: { period: string; parts: NonNullable<FinanceOverviewDto['trend']>['parts'] }) {
  if (parts.software === null || parts.hardware === null) return null
  const sw = BigInt(parts.software)
  const hw = BigInt(parts.hardware)
  const total = sw + hw
  if (total === 0n) return null
  const items = [
    { key: 'sw', label: f.partSoftware, krw: parts.software, pct: percentOf(sw, total), cls: 'fin__seg--sw' },
    { key: 'hw', label: f.partHardware, krw: parts.hardware, pct: percentOf(hw, total), cls: 'fin__seg--hw' },
  ]
  return (
    <div className="fin__parts">
      <span className="fin__parts-title">{f.parts(showDate(period))}</span>
      <div className="fin__parts-body">
        <div className="fin__bar" aria-hidden="true">
          {/* 0 원인 몫은 막대에 칸을 두지 않는다 — 범례에는 남는다 */}
          {items.filter((it) => BigInt(it.krw) > 0n).map((it) => (
            <span key={it.key} className={`fin__seg ${it.cls}`} style={{ flexGrow: share(it.krw, total) }}>{it.label}</span>
          ))}
        </div>
        <ul className="fin__legend" aria-label={f.parts(showDate(period))}>
          {items.map((it) => (
            <li key={it.key}>
              <span className={`fin__swatch ${it.cls}`} aria-hidden="true" />
              <span className="fin__legend-name">{it.label}</span> {won(it.krw)} · {it.pct}%
            </li>
          ))}
        </ul>
      </div>
    </div>
  )
}

/** 줄 머리 — 항목 이름과 보조 줄. 상세가 있으면 이름이 상세로 가는 링크다 */
function Item({ title, sub, href }: { title: string; sub: string; href?: string }) {
  return (
    <th scope="row" data-label={f.cols.item}>
      {href ? <Link className="fin__item fin__item--link" href={href}>{title} <span aria-hidden="true">→</span></Link> : <span className="fin__item">{title}</span>}
      <span className="fin__itemsub">{sub}</span>
    </th>
  )
}

/** 막대 칸 · 범례 표식의 색 — 금액 순 1 ~ 4, "그 외" 는 회색 */
function segClass(rest: boolean, i: number): string {
  return rest ? 'fin__seg--rest' : `fin__seg--${i + 1}`
}

/** 막대 칸의 몫(천분율) — 0 이어도 칸이 보이게 1 */
function share(krw: string, total: bigint): number {
  return Number((BigInt(krw) * BigInt(1000)) / total) || 1
}

function RenewLine({ r, href }: { r: NonNullable<FinanceOverviewDto['renewals']>; href: string }) {
  const total = r.totalKrw ? BigInt(r.totalKrw) : 0n
  return (
    <tr>
      <Item title={f.renewTitle} sub={f.renewSub(r.count)} href={href} />
      <td className="num" data-label={f.cols.amount}>{r.totalKrw !== undefined ? <b className="fin__amount">{won(r.totalKrw)}</b> : f.none}</td>
      <td data-label={f.cols.parts}>
        {r.count === 0 ? <span className="fin__empty">{f.renewNone}</span> : (
          <>
            {r.bars && total > 0n && (
              <>
                {/* 막대는 몫만 보인다 — 작은 칸은 이름이 잘리므로 이름 · 금액은 아래 범례 글에 적는다(색만으로 가르지 않는다,
                    screens "재무 상세" 머리 · 리뷰 143). 숫자는 범례에만 둔다(rulebook 04-ui "같은 숫자를 두 번 적지 않는다") */}
                <div className="fin__bar" aria-hidden="true">
                  {r.bars.map((b, i) => (
                    <span key={b.label} className={`fin__seg ${segClass(b.rest, i)}`} style={{ flexGrow: share(b.krw, total) }}>
                      {b.label}
                    </span>
                  ))}
                </div>
                <ul className="fin__legend" aria-label={f.renewTitle}>
                  {r.bars.map((b, i) => (
                    <li key={b.label}>
                      <span className={`fin__swatch ${segClass(b.rest, i)}`} aria-hidden="true" />
                      <span className="fin__legend-name">{b.label}</span> {won(b.krw)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {r.next && (
              <span className="fin__foot">
                {f.renewNext(showDate(r.next.on), r.next.name)}{r.next.krw !== undefined ? ` ${won(r.next.krw)}` : ''}
              </span>
            )}
          </>
        )}
      </td>
    </tr>
  )
}

function IdleLine({ x, href }: { x: NonNullable<FinanceOverviewDto['idle']>; href: string }) {
  const monthly = x.rows.filter((r) => r.cycle === 'MONTHLY')
  const annual = x.rows.filter((r) => r.cycle === 'ANNUAL')
  const krw = (v: string | null | undefined) => (v === undefined ? '' : v === null ? f.noFx : won(v))
  return (
    <tr>
      <Item title={f.idleTitle} sub={f.idleSub(x.plans)} href={href} />
      <td className="num" data-label={f.cols.amount}>{x.totalKrw !== undefined ? <b className="fin__amount">{won(x.totalKrw)}</b> : f.none}</td>
      <td data-label={f.cols.parts}>
        {x.idleSeats === 0 ? <span className="fin__empty">{f.idleNone}</span> : (
          <>
            {/* 칸이 둘뿐이라 글이 잘리지 않게 글 폭보다 좁아지지 않는다(리뷰 143) */}
            <ul className="fin__bar fin__bar--fit" aria-label={f.idleTitle}>
              <li className="fin__seg fin__seg--used" style={{ flexGrow: x.usedSeats || 0 }}>{f.idleUsed(x.usedSeats)}</li>
              <li className="fin__seg fin__seg--idle" style={{ flexGrow: x.idleSeats }}>{f.idleIdle(x.idleSeats)}</li>
            </ul>
            {/* 결제 주기 나눔(13-182) — 월 결제는 지금 줄일 수 있고(경고색), 연 결제는 다음 갱신 때(안내색). 이름 앞 머리 글로도 가른다 */}
            {monthly.length > 0 && (
              <p className="fin__foot">
                <b className="fin__cut fin__cut--monthly">{f.idleMonthly}</b>{' '}
                {monthly.map((r) => [f.idleSeats(r.label, r.seats), r.krw !== undefined ? f.idleMonthlyWon(krw(r.krw)) : null].filter(Boolean).join(' · ')).join(' · ')}
              </p>
            )}
            {annual.length > 0 && (
              <p className="fin__foot">
                <b className="fin__cut fin__cut--annual">{f.idleAnnual}</b>{' '}
                {annual.map((r) => [
                  f.idleSeats(r.label, r.seats), r.renewOn ? f.idleAnnualOn(showDate(r.renewOn)) : null,
                  r.krw !== undefined ? f.idleAnnualWon(krw(r.krw)) : null,
                ].filter(Boolean).join(' · ')).join(' · ')}
              </p>
            )}
          </>
        )}
      </td>
    </tr>
  )
}

/**
 * 하드웨어 자산 감가액 · 잔존가(screens 재무 개요 ③, 03-flows 13 "하드웨어 감가상각", 리뷰 R-99) — 보조 "n대 · 취득가 ₩n · 정액법", 금액 칸
 * 두 줄(감가액(누계) · 잔존가), 대분류별 잔존가 막대(범례 글), "교체 예상가 올해 ₩n · 내년 ₩n (예상)"(`cost.replacement` 가 보일 때만).
 */
function HardwareLine({ h, href }: { h: NonNullable<FinanceOverviewDto['hardware']>; href: string }) {
  const total = h.residualKrw ? BigInt(h.residualKrw) : 0n
  return (
    <tr>
      <Item title={f.hwTitle} sub={f.hwSub(h.count, h.costKrw === undefined ? null : won(h.costKrw))} href={href} />
      <td className="num" data-label={f.cols.amount}>
        {h.residualKrw === undefined || h.accumulatedKrw === undefined ? f.none : (
          <>
            <span className="fin__amount-sub">{f.accumulated} {won(h.accumulatedKrw)}</span>
            <b className="fin__amount">{f.residual} {won(h.residualKrw)}</b>
          </>
        )}
      </td>
      <td data-label={f.cols.parts}>
        {h.count === 0 ? <span className="fin__empty">{f.hwNone}</span> : (
          h.bars && total > 0n && (
            <>
              <div className="fin__bar" aria-hidden="true">
                {h.bars.map((b, i) => (
                  <span key={b.label} className={`fin__seg ${segClass(b.rest, i)}`} style={{ flexGrow: share(b.krw, total) }}>{b.label}</span>
                ))}
              </div>
              <ul className="fin__legend" aria-label={f.hwTitle}>
                {h.bars.map((b, i) => (
                  <li key={b.label}>
                    <span className={`fin__swatch ${segClass(b.rest, i)}`} aria-hidden="true" />
                    <span className="fin__legend-name">{b.label}</span> {won(b.krw)}
                  </li>
                ))}
              </ul>
            </>
          )
        )}
        {h.replacement && <span className="fin__foot">{f.hwReplacement(won(h.replacement.thisYearKrw), won(h.replacement.nextYearKrw))}</span>}
        {h.excluded > 0 && <span className="fin__foot">{f.excluded(h.excluded)}</span>}
      </td>
    </tr>
  )
}
