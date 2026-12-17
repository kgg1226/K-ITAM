import Link from 'next/link'
import { dayClass, daysLeftText } from '@/core/domain/day'
import { amount, won } from '@/core/domain/money-view'
import { PRICE_BASIS_DEFAULT, monthlyUnitPrice } from '@/core/domain/plan-price'
import { showDate } from '@/core/ui/date'
import { MoreMenu, type MoreItem } from '@/core/ui/more-menu'
import { SeatUse } from '@/core/ui/seat-tag'
import { CHIP_NO_PLAN, CHIP_SHARED, type PlanDto } from '@/modules/account/reads'
import type { IdlePlanSeatsDto, PlanRenewalDto } from '../dto'
import { SeatGrid } from './software-info'
import { ko } from '../locales/ko'

/**
 * 플랜 요약 표(screens.md "소프트웨어 상세 — 계정 탭", 03-decisions 13-64, 리뷰 R-37). **플랜마다 한 줄** — 플랜 · 시트("사용 n시트" 와 막대, 13-193 ①) ·
 * 좌석당 월 단가 · 계약 · ⋯. 계정이 없는 플랜도 한 줄이고, 플랜 없는 계정(관리 전용) · 공용 계정이 있으면 끝에 한 줄씩 붙는다.
 * 예전 계정 표의 플랜 묶음 머리(좌석 · 갱신 · 근거 · "이 플랜의 계약 추가")를 이 표가 이어받았다.
 *
 * - 플랜 이름은 링크다 — 누르면 아래 계정 목록이 그 플랜 칩으로 걸러지고(`chipHref`), 지금 켜진 줄은 `aria-current` 로 알린다.
 * - 칸은 받은 값이 있을 때만 그린다: 좌석은 `software.seats`, 좌석당 월 단가는 `software.planPrice`(`showPrice`),
 *   계약은 `cost` 조회(`renewals` 가 `null` 이 아닐 때). 숨긴 칸은 열째 빠진다.
 * - 좌석당 월 단가 = 단가 ÷ 단가 기준(`core/domain/plan-price.ts` — 플랜 칸의 "월로 환산" 과 같은 함수). R-38 까지 참고값이다.
 *   **"월 환산" 칸**(플랜 단가로 센 이번 달 비용 — 05-questions R37-1, 리뷰 R-38)은 `costs` 가 있을 때만. "월 비용" 은 쓰지 않는 말이다(06-glossary).
 * - 빈 좌석이 있는 단가 플랜은 **좌석 칸 아래 한 줄**(03-decisions 13-182 · 13-184, 리뷰 R-97) — 월 결제 · 계약 없음 "축소 가능 · 매월 ₩x"(경고색),
 *   연 결제 "다음 갱신 시 축소 권고(날짜) · 연 ₩x"(안내색). 색만으로 가르지 않는다 — 글이 다르다. `costs` 에 `idle` 이 있을 때만(`cost.amount`).
 * - 인포그래픽형(리뷰 R-155, 시안 `SoftwareDetailInfo` "플랜 요약") — 표의 짜임(줄 · 칸 · 머리)은 그대로 두고 **줄마다 카드**로 그린다. 넓으면 두 칸 격자,
 *   좁으면 한 칸. 시트 칸에 시트 격자를 더하고 막대는 감춘다. 칸 이름은 머리 줄 대신 `data-label` 로 붙는다.
 * - (예전) 좁으면(표 너비 34rem 아래) 줄마다 카드로 쌓는다 — 머리 줄을 숨기고 칸마다 `data-label` 을 이름으로 붙인다
 *   (Modern Web Guidance "responsive-table"). 가로로 밀지 않으므로 ⋯ 메뉴가 잘리지 않는다.
 */
/** 빈 좌석 줄(13-182 · 13-184) — 월 결제는 경고색, 연 결제는 안내색. 환율이 없으면 금액 자리에 "환율 없음" */
function IdleLine({ idle }: { idle: IdlePlanSeatsDto }) {
  const money = idle.krw === null ? ko.noFx : won(idle.krw)
  return idle.cycle === 'ANNUAL'
    ? <small className="plan-summary__idle plan-summary__idle--annual">{ko.idleAnnual(showDate(idle.renewOn), money)}</small>
    : <small className="plan-summary__idle plan-summary__idle--monthly">{ko.idleMonthly(money)}</small>
}

/** 플랜 줄 끝 ⋯ 단추의 id — 그 메뉴가 연 칸(플랜 수정 · 삭제)이 닫히면 초점이 이 단추로 돌아온다(`side-panel.tsx`) */
export const planMoreId = (planId: string) => `plan-more-${planId}`

export function PlanSummary({ plans, renewals, earliestRenewOn = null, showPrice, counts, chip, chipHref, moreOf, costs = null, unpricedCovered = [] }: {
  plans: PlanDto[]
  /** 플랜별 갱신일 — `cost` 조회가 없으면 `null`(계약 칸을 그리지 않는다) */
  renewals: PlanRenewalDto[] | null
  /**
   * 위 요약 카드 "가장 이른 갱신" 의 날짜 — 플랜 갱신일이 이와 같으면 계약 칸은 "계약 있음" 꼬리표만 두고 날짜를 다시 적지 않는다.
   * 다를 때만 날짜 한 줄(03-decisions 13-247, 리뷰 R-184). 요약 카드가 없으면 `null`
   */
  earliestRenewOn?: string | null
  showPrice: boolean
  /** 플랜 없는 계정 · 공용 계정의 수 — 0 이면 그 줄을 그리지 않는다 */
  counts: { noPlan: number; shared: number }
  /** 지금 켜진 칩 */
  chip: string
  chipHref: (chip: string) => string
  /** 줄 끝 ⋯ 의 항목(플랜 수정 · 삭제 · 이 플랜의 계약 추가) — 없으면 그 칸을 그리지 않는다 */
  moreOf: (plan: PlanDto) => MoreItem[]
  /**
   * 플랜 단가로 센 이번 달 비용(03-flows 13, 리뷰 R-38) — `cost.amount` 가 없으면 `null`(월 환산 칸을 그리지 않는다).
   * 단가 플랜만 들어 있다 — 없는 플랜은 "계약으로 셈"
   */
  costs?: Record<string, { seats?: number; unitMonthly?: string; currency: string; krw: string | null; idle?: IdlePlanSeatsDto }> | null
  /** 단가 플랜과 함께 소프트웨어 전체 계약에 덮인 단가 없는 플랜(13-122) — 표 아래 경고 */
  unpricedCovered?: readonly string[]
}) {
  const showSeats = plans.some((p) => p.seatTotal !== undefined)
  const renewOf = new Map((renewals ?? []).map((r) => [r.planId, r]))
  const more = new Map(plans.map((p) => [p.id, moreOf(p)]))
  const showMore = [...more.values()].some((m) => m.length > 0)
  if (plans.length === 0 && counts.noPlan === 0 && counts.shared === 0) return <p className="empty">{ko.planSummaryEmpty}</p>

  /** 플랜이 아닌 줄(플랜 없음 · 공용 계정) — 좌석 칸에는 계정 수, 나머지는 "—" */
  const extra = (key: string, label: string, note: string | null, n: number) => (
    <tr key={key} className={chip === key ? 'is-on' : undefined}>
      <th scope="row">
        <Link href={chipHref(key)} scroll={false} aria-current={chip === key ? 'true' : undefined}>{label}</Link>
        {note && <small className="plan-summary__note">{note}</small>}
      </th>
      {showSeats && <td data-label={ko.colSeatsUsed}><span className="num">{n}</span></td>}
      {showPrice && <td data-label={ko.colUnitMonthly} className="num">—</td>}
      {costs && <td data-label={ko.colPlanCost} className="num">—</td>}
      {renewals && <td data-label={ko.contractTitle}>—</td>}
      {showMore && <td className="plan-summary__more" />}
    </tr>
  )

  return (
    <div className="plan-summary plan-summary--cards">
      <table>
        <caption>{ko.planSummaryCaption}</caption>
        <thead>
          <tr>
            <th scope="col">{ko.colPlanShort}</th>
            {showSeats && <th scope="col">{ko.colSeatsUsed}</th>}
            {showPrice && <th scope="col" className="num">{ko.colUnitMonthly}</th>}
            {costs && <th scope="col" className="num">{ko.colPlanCost}</th>}
            {renewals && <th scope="col">{ko.contractTitle}</th>}
            {showMore && <th scope="col"><span className="sr-only">{ko.planMoreCol}</span></th>}
          </tr>
        </thead>
        <tbody>
          {plans.map((p) => {
            const r = renewOf.get(p.id)
            const monthly = p.unitPrice ? monthlyUnitPrice(p.unitPrice, p.unitPriceMonths ?? PRICE_BASIS_DEFAULT) : null
            const items = more.get(p.id) ?? []
            return (
              <tr key={p.id} className={chip === p.id ? 'is-on' : undefined}>
                <th scope="row">
                  <Link href={chipHref(p.id)} scroll={false} aria-current={chip === p.id ? 'true' : undefined}>{p.name ?? '—'}</Link>
                </th>
                {showSeats && (
                  <td data-label={ko.colSeatsUsed}>
                    {p.used !== undefined && p.seatTotal !== undefined ? (
                      // "사용 n시트" 와 막대, 넘을 때만 "n시트 초과" · 남을 때만 "미사용 n시트" — 상한 숫자는 적지 않는다(13-193 ①).
                      // 상한이 없으면 막대 없이 이용자 수(03-flows 10 "상한 없는 플랜")
                      <>
                        {/* 시트 격자(인포그래픽형, 리뷰 R-155 · README 공통 판단 5) — 글자 "사용 n시트" · 꼬리표가 같은 뜻을 말한다(상한 숫자는 적지 않는다, 13-193 ①) */}
                        {p.seatTotal !== null && <SeatGrid used={p.used} total={p.seatTotal} />}
                        <SeatUse used={p.seatTotal === null ? (p.members ?? p.used) : p.used} total={p.seatTotal} className="plan-summary__seat" />
                      </>
                    ) : '—'}
                    {costs?.[p.id]?.idle && <IdleLine idle={costs[p.id]!.idle!} />}
                  </td>
                )}
                {showPrice && (
                  <td data-label={ko.colUnitMonthly} className="num">
                    {monthly === null ? '—' : Number(monthly) === 0 ? ko.planFree : amount(monthly, p.currency)}
                  </td>
                )}
                {costs && (
                  // 월 환산(03-flows 13) — 단가 플랜은 "좌석 n석 × 월 x" 와 그 곱, 단가 없는 플랜은 "계약으로 셈"
                  <td data-label={ko.colPlanCost} className="num">
                    {costs[p.id] ? (
                      <>
                        {costs[p.id]!.krw === null ? <span className="tag tag--warn">{ko.noFx}</span> : <b>{won(costs[p.id]!.krw!)}</b>}
                        {/* 셀 좌석 · 단가가 둘 다 보일 때만 온다(07-permissions) */}
                        {costs[p.id]!.seats !== undefined && costs[p.id]!.unitMonthly !== undefined && (
                          <small className="plan-summary__cost">{ko.planSeatsNote(costs[p.id]!.seats!, amount(costs[p.id]!.unitMonthly!, costs[p.id]!.currency))}</small>
                        )}
                      </>
                    ) : <span className="plan-summary__note">{ko.planByContract}</span>}
                  </td>
                )}
                {renewals && (
                  <td data-label={ko.contractTitle}>
                    <span className={`tag${r?.from ? ' tag--ok' : ' tag--quiet'}`}>{r?.from ? ko.planContractYes : ko.planRenewNone}</span>
                    {/* 날짜는 위 "가장 이른 갱신" 과 다를 때만 한 줄 — 같으면 꼬리표만. 출처("소프트웨어 계약을 따름")는 적지 않는다(13-247, 리뷰 R-184) */}
                    {r?.renewOn && r.renewOn !== earliestRenewOn && (
                      <small className="plan-summary__renew">
                        {ko.planHeadRenew} <span className="num">{showDate(r.renewOn)}</span>
                        {/* 남은 날은 날짜 뒤 한 덩어리 — 줄을 바꿔도 구분점이 줄 머리에 오지 않게(리뷰 R-164, R-145 와 같은 방법) */}
                        {r.renewDays !== null && (
                          <span className="plan-summary__renew-tail">
                            {' '}<span className={`dday ${dayClass(r.renewDays)}`}>
                              {daysLeftText(ko.dayEvent.renew, r.renewDays)}
                            </span>
                          </span>
                        )}
                      </small>
                    )}
                  </td>
                )}
                {showMore && (
                  <td className="plan-summary__more">
                    {items.length > 0 && <MoreMenu items={items} buttonClass="btn btn--sm more__btn" label={ko.planRowMore(p.name ?? '—')} buttonId={planMoreId(p.id)} />}
                  </td>
                )}
              </tr>
            )
          })}
          {counts.noPlan > 0 && extra(CHIP_NO_PLAN, ko.chipNoPlan, ko.noPlanRowNote, counts.noPlan)}
          {counts.shared > 0 && extra(CHIP_SHARED, ko.sharedTitle, null, counts.shared)}
        </tbody>
      </table>
      {/* 단가 플랜과 단가 없는 플랜을 한 계약이 덮으면 단가 없는 플랜의 비용이 빠진다(13-122) — 계약 탭과 같은 경고 */}
      {costs && unpricedCovered.length > 0 && (
        <p className="field-warn" role="note">{ko.planMixedWarn(unpricedCovered.join(' · '))}</p>
      )}
    </div>
  )
}
