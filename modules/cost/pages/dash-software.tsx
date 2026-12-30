import type { PanelProps } from '@/core/slots'
import { currencySymbol, rate, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import Link from 'next/link'
import { financeTeamCostHref } from '@/core/ui/links'
import { getSoftwareCard } from '../service'
import type { CostTabDto, SoftwareCardDto } from '../dto'
import { ko } from '../locales/ko'
import { CostCard } from './cost-card'
import { TEAM_SORTS, type TeamSort } from '../rules'

const d = ko.dash

/** 조각 안의 이동은 화면의 언어 경로를 붙인다 */
export const withLocale = (tabs: CostTabDto[], locale: string): CostTabDto[] =>
  tabs.map((t) => ({ ...t, lines: t.lines.map((l) => (l.href ? { ...l, href: `/${locale}${l.href}` } : l)) }))

/** 외화 문구 한 줄(03-flows 13 "외화 문구") — 외화 계약이 없으면 null */
export function fxLine(c: Pick<SoftwareCardDto, 'fx'>): string | null {
  if (c.fx.length === 0) return null
  const refs = c.fx.map((f) => d.fxRef(showDate(f.date), currencySymbol(f.currency), rate(f.rate))).join(' · ')
  return `${d.fxNote} ${d.fxRefHead} ${refs}`
}

/**
 * 소프트웨어 비용 카드(03-flows 13 "대시보드의 비용"). 2026-12-04 대시보드에서 **비용·계약 화면의 "비교" 탭으로 옮겼다**(03-decisions 13-186,
 * 리뷰 R-98) — 셈 · 비교 기준 · 범주색 · 회색 줄 · 외화 문구는 그대로다. 카드 아래에 접은 "이번 달 비용의 산출 근거 n건"(13-393 ① · 리뷰 R-337) —
 * 계약별 산출 근거 표와 외화 문구. 표는 계약 금액을 보이므로 `cost.amount` 도 보일 때만(service 가 `thisMonth` 를 싣지 않는다). 표가 있으면 외화 문구는
 * 펼친 곳에만 두고(같은 글을 두 번 적지 않는다), 표가 없으면 카드 아래 주석에 둔다. `cost.dashSoftware` 가 숨김이면 부르지 않는다(05-questions X-1).
 */
export default async function DashSoftware({ ctx, locale, card, sort, team }: PanelProps & { card?: string; sort?: string; team?: string }) {
  const c = await getSoftwareCard(ctx)
  const notes: string[] = []
  const fx = fxLine(c)
  const table = c.thisMonth && c.thisMonth.rows.length > 0 ? c.thisMonth : null
  if (fx && !table) notes.push(fx)
  // 일회성 계약 안내는 카드 맨 아래(2026-11-25, 03-decisions ⑩ S-16)
  if (BigInt(c.oneTimeKrw) > 0n) notes.push(d.oneTimeNote(won(c.oneTimeKrw), c.oneTimeCount))
  return (
    <>
    <CostCard
      locale={locale}
      id="cost-sw"
      title={d.swTitle}
      basis={d.basis(showDate(c.period))}
      // 월 환산 · 연 비용은 위 카드 줄로 옮겼다 — 같은 숫자를 두 번 보이지 않는다(03-decisions 13-102). 지난달 대비는 그리지 않는다
      figures={[
        { label: d.unused, value: won(c.unusedKrw), unit: d.perMonth, sub: d.seatCount(c.unusedSeats), tone: 'warn' },
      ]}
      tabs={withLocale(c.tabs, locale)}
      users={c.users}
      notes={notes}
      // 이번 달에 걸친 계약이 없고 다음 달 이후에 시작하는 계약이 있으면 까닭을 말한다(03-decisions 13-77)
      empty={c.nextStartDay ? d.emptyNext(showDate(c.nextStartDay)) : undefined}
      initialTab={card}
      // 팀별 머리의 "1인당 월간 비용 추이 →"(screens "재무 상세", 리뷰 R-100) — 상세는 이 카드와 같은 공개 설정(`cost.dashSoftware`)이다
      tabLinks={{ team: { label: ko.finx.teamLink, href: financeTeamCostHref(locale) } }}
      // 팀별 1인당 화면에서 팀을 눌러 오면 팀별 표를 1인당 큰 순으로, 그 팀을 꺼내 연다(13-204 ③ — 주소의 sort · team). 모르는 값이면 기본
      teamView={{ sort: (TEAM_SORTS as readonly string[]).includes(sort ?? '') ? (sort as TeamSort) : null, team: team ?? null }}
    />
    {table && (
      <details className="cost-card month-basis">
        <summary id="month-share-title" className="month-basis__summary">
          {d.monthTitle} <span className="tag tag--quiet">{d.monthCount(table.rows.length + table.more)}</span>
        </summary>
        <MonthShare t={table} locale={locale} />
        {fx && <p className="cost-card__note">{fx}</p>}
      </details>
    )}
    </>
  )
}

/**
 * 이번 달 비용의 산출 근거 표(03-decisions 13-105 · 13-393 ①). 줄은 이번 달에 걸친 소프트웨어 계약, 이달 분 큰 순 열 줄까지.
 * 모든 줄의 합 = 대시보드 월간 비용 카드의 소프트웨어 월간 비용. 이름은 감싼 `details` 의 `summary`(#month-share-title)가 준다.
 */
export function MonthShare({ t, locale }: { t: NonNullable<SoftwareCardDto['thisMonth']>; locale: string }) {
  const cols = d.monthCols
  return (
    <div className="month-share">
      {/* 좁은 화면에서는 이 칸 안에서만 가로로 민다 — 키보드로도 밀 수 있게 초점을 받고, 제목으로 이름을 단다(Modern Web Guidance responsive-table) */}
      <div className="month-share__scroll" role="region" aria-labelledby="month-share-title" tabIndex={0}>
        <table className="month-share__table">
          <thead>
            <tr>
              <th scope="col">{cols.software}</th><th scope="col">{cols.period}</th>
              <th scope="col" className="num">{cols.amount}</th><th scope="col" className="num">{cols.months}</th>
              <th scope="col" className="num">{cols.share}</th>
            </tr>
          </thead>
          <tbody>
            {t.rows.map((r) => (
              // 플랜 단가 줄(13-124) — 계약 기간 칸 "단가 기준", 금액 칸 "좌석 n석 × 월 x". 단가 플랜에 덮인 계약은 이달 분 "—" · "단가로 셈"
              <tr key={r.contractId ?? `plan:${r.label}`} className={r.kind === 'PLAN' ? 'month-share__plan' : undefined}>
                <th scope="row">{r.label}</th>
                <td className={r.kind === 'PLAN' ? undefined : 'mono'}>
                  {r.kind === 'PLAN' ? d.monthPlanBasis : <>{showDate(r.startDay)} ~ {showDate(r.endDay)}</>}
                </td>
                <td className="num">{r.kind === 'PLAN' ? r.note : won(r.amountKrw ?? '0')}</td>
                <td className="num">{r.kind === 'PLAN' ? '—' : (r.months ?? d.monthMonthly)}</td>
                <td className="num">
                  {r.shareKrw === null ? <span className="month-share__none">— <small>{r.kind === 'PLAN' ? '' : r.note}</small></span> : <b>{won(r.shareKrw)}</b>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {t.more > 0 && <p className="month-share__more"><Link href={`/${locale}/costs`}>{d.monthMore(t.more)}</Link></p>}
    </div>
  )
}
