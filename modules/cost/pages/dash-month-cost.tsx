import Link from 'next/link'
import { amount, changeText, won } from '@/core/domain/money-view'
import type { PanelProps } from '@/core/slots'
import { showDate } from '@/core/ui/date'
import { contractListHref } from '@/core/ui/links'
import { cloudText } from '@/core/locales/ko'
import { canSeeCost } from '@/core/domain/auth/policy'
import { getCloudEstimateLine, getMonthCostTrend, getSoftwareFigures } from '../service'
import type { MonthCostTrendDto } from '../dto'
import { ko } from '../locales/ko'
import { FinStack, type StackPart } from './fin-stack'

const t = ko.info

type Point = MonthCostTrendDto['points'][number]

/**
 * 대시보드 월간 비용 카드(screens "대시보드" 카드 배치, 03-decisions 13-226 · 13-393 ①, 리뷰 R-337, 기준 그림 `mockup/dashboard-cost-1230/dashboard-after.png`).
 * 카드 줄의 첫 줄을 전체 너비로 쓴다 — 하드웨어 자산 카드(lifecycle, order 10)보다 앞이라 order 5. 판정은 예전 월 환산 카드와 같은 `cost.dashSoftware`.
 * - 큰 금액 · 전월 대비 % · 소프트웨어 연 비용 · 클라우드 추정액 줄은 예전 카드 그대로.
 * - 범례 한 줄 — 세 구분의 색 견본과 이번 달 금액. 세 금액의 합 = 큰 금액(`getMonthCostTrend` 의 이번 달 점).
 * - 최근 12개월 누적 막대(`FinStack`) — 아래부터 월 결제 `--paid` · 연 결제 월분 `--accrued` · 하드웨어 감가상각 `--cg`, 막대 위 합계는 "₩195.5만"(13-380),
 *   이번 달은 굵은 글자. 구간별 금액과 전월 대비 % 는 칸의 title 과 숨은 글. 막대는 `cost` 조회와 `cost.amount` 가 보일 때만(service 가 판정).
 */
export default async function DashMonthCost({ ctx, locale, starting }: PanelProps) {
  const [f, trend, cloud] = await Promise.all([
    getSoftwareFigures(ctx),
    canSeeCost(ctx) ? getMonthCostTrend(ctx) : Promise.resolve(null),
    // 이번 달 클라우드 추정액(03-flows 38) — 큰 숫자에 섞지 않고 보조 줄 아래 회색 한 줄
    getCloudEstimateLine(ctx),
  ])
  const points = trend?.points ?? []
  const last = points[points.length - 1]
  // 큰 금액 — 막대가 있으면 그 이번 달 합(소프트웨어 + 하드웨어 감가상각), 없으면 소프트웨어 월간 비용(예전 카드와 같은 값)
  const total = last?.krw ?? f.monthKrw
  const parts = last ? partsOf(points) : []
  const max = Math.max(...points.map((p) => Number(p.krw)), 0)
  const cloudHref = `${contractListHref(locale)}?cycle=MONTHLY`
  // 시작 순서가 보이는 동안 빈 카드는 그리지 않는다(리뷰 R-342) — 금액이 0 이고 막대 대신 빈 상태 글이 보일 때
  if (starting && Number(total) === 0 && cloud.length === 0 && (!trend || points.length < 2 || max === 0)) return null
  return (
    <section className="info-card info-card--month" aria-labelledby="info-month">
      <header className="info-card__head">
        <h2 id="info-month" className="info-card__title"><Link href={`/${locale}/costs`}>{t.monthTitle}</Link></h2>
        <p className="info-card__note">{last?.hardware != null ? t.monthNoteBoth : t.monthNoteSoftware} · {ko.dash.basis(showDate(f.period))}</p>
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
      {/* 범례 한 줄 — 이번 달 세 구분의 금액. 색 견본은 그림이고 이름이 글로 있다(색만으로 가르지 않는다) */}
      {last && parts.length > 1 && (
        <ul className="info-month__legend">
          {parts.map((p) => (
            <li key={p.key}>
              <span className={`fin__swatch fin-line__tone--${p.tone}`} aria-hidden="true" />
              <span>{p.label} <b className="tnum">{won(p.values[p.values.length - 1]!)}</b></span>
            </li>
          ))}
        </ul>
      )}
      {trend && (points.length < 2 ? (
        <p className="info-card__empty">{t.trendOne}</p>
      ) : max === 0 ? (
        <p className="info-card__empty info-card__empty--chart">{t.trendNone}</p>
      ) : (
        <div className="info-month__trend">
          <p className="info-card__note">{t.trendNote}</p>
          <FinStack
            label={t.chartLabel(showDate(points[0]!.period), showDate(last!.period))}
            periods={points.map((p) => p.period)}
            parts={parts}
            legend={false}
            monthText={(period) => t.monthName(Number(period.slice(5, 7)))}
            detail={(i) => detailOf(points[i]!, parts, i)}
          />
        </div>
      ))}
    </section>
  )
}

/** 쌓인 막대의 칸 — 아래부터 월 결제 · 연 결제 월분 · 하드웨어 감가상각. 공개 설정으로 숨긴 구분(null)은 칸이 없다 */
function partsOf(points: readonly Point[]): StackPart[] {
  const first = points[0]!
  const col = (pick: (p: Point) => string | null) => points.map((p) => pick(p) ?? '0')
  const parts: StackPart[] = []
  if (first.monthly !== null) parts.push({ key: 'monthly', label: ko.fin.payMonthly, tone: 'paid', values: col((p) => p.monthly) })
  if (first.annual !== null) parts.push({ key: 'annual', label: ko.fin.payAnnual, tone: 'accrued', values: col((p) => p.annual) })
  if (first.hardware !== null) parts.push({ key: 'hardware', label: ko.fin.partHardware, tone: 'g', values: col((p) => p.hardware) })
  return parts
}

/** 칸의 title — "2026/12 ₩1,955,366 · 월 결제 ₩283,000 · 연 결제 월분 ₩759,090 · 하드웨어 감가상각 ₩913,276 · 전월 대비 -49.6%" */
function detailOf(p: Point, parts: readonly StackPart[], i: number): string {
  return [
    `${showDate(p.period)} ${won(p.krw)}`,
    ...parts.map((x) => `${x.label} ${won(x.values[i]!)}`),
    ...(i === 0 ? [] : [`${t.monthDiff} ${p.pct === null ? '—' : changeText(p.pct)}`]),
  ].join(' · ')
}
