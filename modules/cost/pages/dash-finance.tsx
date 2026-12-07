import type { PanelProps } from '@/core/slots'
import { changeText, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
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
 * 대시보드 재무 개요(screens "대시보드" 재무 개요, 03-flows 13 "재무 개요와 상세", 03-decisions 13-185 · 13-182, 리뷰 R-98,
 * 기준 시안 `docs/design/mockup/finance-1204/Finance-Overview`). slot 이 `cost` 조회 권한과 `cost.dashSoftware` 를 보고 부른다.
 * 아직 셀 수 없는 줄(하드웨어 감가액 · 잔존가 — R-99, 내년 예상 — R-101)은 그리지 않는다. 상세 페이지가 아직 없어 줄에 링크를 두지 않는다.
 */
export default async function DashFinance({ ctx }: PanelProps) {
  const o = await getFinanceOverview(ctx)
  if (!o.trend && !o.renewals && !o.idle) return null
  return (
    <section className="fin" aria-labelledby="fin-title">
      <h2 id="fin-title" className="fin__title">{f.title}</h2>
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
          {o.renewals && <RenewLine r={o.renewals} />}
          {o.idle && <IdleLine x={o.idle} />}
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
      <p className="fin__note">{f.trendNote} {f.pctLegend}</p>
    </div>
  )
}

/** 줄 머리 — 항목 이름과 보조 줄 */
function Item({ title, sub }: { title: string; sub: string }) {
  return (
    <th scope="row" data-label={f.cols.item}>
      <span className="fin__item">{title}</span>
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

function RenewLine({ r }: { r: NonNullable<FinanceOverviewDto['renewals']> }) {
  const total = r.totalKrw ? BigInt(r.totalKrw) : 0n
  return (
    <tr>
      <Item title={f.renewTitle} sub={f.renewSub(r.count)} />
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

function IdleLine({ x }: { x: NonNullable<FinanceOverviewDto['idle']> }) {
  const monthly = x.rows.filter((r) => r.cycle === 'MONTHLY')
  const annual = x.rows.filter((r) => r.cycle === 'ANNUAL')
  const krw = (v: string | null | undefined) => (v === undefined ? '' : v === null ? f.noFx : won(v))
  return (
    <tr>
      <Item title={f.idleTitle} sub={f.idleSub(x.plans)} />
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
