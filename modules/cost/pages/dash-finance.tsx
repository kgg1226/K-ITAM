import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { changeText, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { financeForecastHref, financeHardwareHref, financeIdleSeatsHref, financeRenewalsHref } from '@/core/ui/links'
import { idleTop, partPercents } from '../rules'
import { getFinanceOverview } from '../service'
import type { FinanceOverviewDto } from '../dto'
import { ko } from '../locales/ko'
import { FinStack, type StackPart } from './fin-stack'

const f = ko.fin

/** 증감률 글 — 부호를 늘 붙인다(색만으로 가르지 않는다, 표기는 money-view). 견줄 수 없으면 "—" */
function pctText(p: number | null): string {
  return p === null ? f.none : changeText(p)
}

function Pct({ p }: { p: number | null }) {
  const tone = p === null || p === 0 ? '' : p > 0 ? ' fin__pct--up' : ' fin__pct--down'
  return <span className={`fin__pct${tone}`}>{pctText(p)}</span>
}

/**
 * 대시보드 재무 개요(screens "대시보드" 재무 개요, 03-flows 13 "재무 개요와 상세", 03-decisions 13-185 · 13-182 · 13-187, 리뷰 R-98 · R-99,
 * 기준 시안 `docs/design/mockup/finance-1204/Finance-Overview`). slot 이 `cost` 조회 권한과 `cost.dashSoftware` · `cost.dashHardware` 가운데
 * 하나를 보고 부른다. 줄 넷 — 갱신 예정 · 미사용 좌석 · 하드웨어 · 내년 예상(R-101). 줄 이름이 상세로 가는 링크다(하드웨어 R-99, 갱신 예정 · 미사용 좌석 R-100,
 * 내년 예상 R-101).
 */
export default async function DashFinance({ ctx, locale }: PanelProps) {
  const o = await getFinanceOverview(ctx)
  if (!o.trend && !o.renewals && !o.idle && !o.hardware && !o.forecast) return null
  return (
    <section className="fin" aria-labelledby="fin-title">
      {/* 그린 줄 넷 모두 상세가 있다(R-99 · R-100 · R-101) — 줄 이름이 링크 모양이라 따로 안내하지 않는다(13-247, R-182) */}
      <div className="fin__top">
        <h2 id="fin-title" className="fin__title">{f.title}</h2>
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
          {o.forecast && <ForecastLine x={o.forecast} href={financeForecastHref(locale)} />}
        </tbody>
      </table>
    </section>
  )
}

type TrendPoint = NonNullable<FinanceOverviewDto['trend']>['points'][number]

function Trend({ t }: { t: NonNullable<FinanceOverviewDto['trend']> }) {
  const n = t.points.length
  const last = t.points[n - 1]!
  const first = t.points[0]!
  // 쌓인 막대(13-211) — 아래부터 소프트웨어 월 결제 · 연 결제 월분 · 하드웨어 감가상각. 공개 설정으로 숨긴 몫(null)은 칸이 없다
  const parts: StackPart[] = []
  const col = (pick: (p: TrendPoint) => string | null) => t.points.map((p) => pick(p) ?? '0')
  if (first.monthly !== null) parts.push({ key: 'monthly', label: f.payMonthly, tone: 'paid', values: col((p) => p.monthly) })
  if (first.annual !== null) parts.push({ key: 'annual', label: f.payAnnual, tone: 'accrued', values: col((p) => p.annual) })
  if (first.hardware !== null) parts.push({ key: 'hardware', label: f.partHardware, tone: 'g', values: col((p) => p.hardware) })
  return (
    <div className="fin__trend">
      <div className="fin__head">
        <h3 className="fin__sub">{f.trendTitle}</h3>
        <span>{showDate(last.period)} <b>{won(last.krw)}</b></span>
        <span>{f.monthPct} <Pct p={t.monthPct} /></span>
      </div>
      <FinStack
        label={f.chartLabel(showDate(first.period), showDate(last.period), won(last.krw))}
        periods={t.points.map((p) => p.period)}
        parts={parts}
        below={(i) => (i === 0 ? <span className="fin__pct">{f.base}</span> : <Pct p={t.points[i]!.pct} />)}
      />
      <Parts period={last.period} parts={t.parts} />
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
  const pct = partPercents(parts.software, parts.hardware)
  const items = [
    { key: 'sw', label: f.partSoftware, krw: parts.software, pct: pct.software, cls: 'fin__seg--sw' },
    { key: 'hw', label: f.partHardware, krw: parts.hardware, pct: pct.hardware, cls: 'fin__seg--hw' },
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
  // 플랜은 금액 큰 순 셋만 적고 나머지는 "그 외 n개"(13-247, R-182). 결제 주기 나눔(13-182)은 그 셋 안에서 그대로
  const top = idleTop(x.rows)
  const monthly = top.filter((r) => r.cycle === 'MONTHLY')
  const annual = top.filter((r) => r.cycle === 'ANNUAL')
  const rest = x.rows.length - top.length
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
            {rest > 0 && <p className="fin__foot">{f.idleRest(rest)}</p>}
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
        {/* 계산 대상이 없으면 짧은 한 줄만 — 교체 예상 ₩0 · 제외 대수 줄을 따로 적지 않는다(13-247, R-182) */}
        {h.count === 0 ? <span className="fin__empty">{f.hwNone(h.excluded)}</span> : (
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
        {h.count > 0 && h.replacement && <span className="fin__foot">{f.hwReplacement(won(h.replacement.thisYearKrw), won(h.replacement.nextYearKrw))}</span>}
        {h.count > 0 && h.excluded > 0 && <span className="fin__foot">{f.excluded(h.excluded)}</span>}
      </td>
    </tr>
  )
}

/**
 * 내년 소프트웨어 라이선스 예상 비용(screens 재무 개요 ④, 03-flows 13 표 "내년 예상 비용", 03-decisions 13-189, 리뷰 R-101) — 보조 "올해 대비 +n% · 예상",
 * 금액 칸은 내년 예상 합계, 올해 · 내년 예상 막대 둘(이름 · 금액을 글로), "가장 많이 오르는 항목 · 이름 +₩n". 금액은 `cost.amount` 가 보일 때만.
 */
function ForecastLine({ x, href }: { x: NonNullable<FinanceOverviewDto['forecast']>; href: string }) {
  const now = x.thisYearKrw ? BigInt(x.thisYearKrw) : 0n
  const next = x.nextYearKrw ? BigInt(x.nextYearKrw) : 0n
  const max = now > next ? now : next
  const pct = x.pct === null ? f.none : `${x.pct > 0 ? '+' : ''}${x.pct}%`
  return (
    <tr>
      <Item title={f.forecastTitle} sub={f.forecastSub(pct)} href={href} />
      <td className="num" data-label={f.cols.amount}>{x.nextYearKrw !== undefined ? <b className="fin__amount">{won(x.nextYearKrw)}</b> : f.none}</td>
      <td data-label={f.cols.parts}>
        {x.count === 0 && <span className="fin__empty">{f.forecastNone}</span>}
        {x.count > 0 && x.thisYearKrw !== undefined && x.nextYearKrw !== undefined && max > 0n && (
          <>
            <dl className="fin__compare">
              <div>
                <dt>{f.forecastThis}</dt>
                <dd><span className="fin__compare-track" aria-hidden="true"><span className="fin__compare-fill fin__compare-fill--base" style={{ inlineSize: `${Number((now * 1000n) / max) / 10}%` }} /></span>{won(x.thisYearKrw)}</dd>
              </div>
              <div>
                <dt>{f.forecastNext}</dt>
                <dd><span className="fin__compare-track" aria-hidden="true"><span className="fin__compare-fill fin__compare-fill--up" style={{ inlineSize: `${Number((next * 1000n) / max) / 10}%` }} /></span>{won(x.nextYearKrw)}</dd>
              </div>
            </dl>
            {x.top && <span className="fin__foot">{f.forecastTop(x.top.name, won(x.top.upKrw))}</span>}
          </>
        )}
      </td>
    </tr>
  )
}
