import type { ReactNode } from 'react'
import { manWon, won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { StackScrollNow } from './stack-scroll-now'

export type StackPart = {
  key: string
  /** 범례와 칸 금액 앞에 적는 이름 — 색만으로 가르지 않는다 */
  label: string
  /**
   * 칸 색 — 결제 주기는 비용 막대 색 `'paid'`(월 결제) · `'accrued'`(연 결제 월분), 하드웨어 감가상각은 `'g'`(`--cg`), 그 밖의 몫은
   * 범주색 차례 1 ~ 6(`fin-line__fill--n`). 비용 막대에 범주색을 섞으면 같은 화면의 팀 선(범주색)과 색이 두 뜻이 되고, `--c3` 은 `--paid` 와
   * 같은 청록 계열이라 붙어 보인다(design-system "차트", 03-decisions 13-233 ③, 리뷰 R-146 · R-148)
   */
  tone: number | 'paid' | 'accrued' | 'g'
  /** 달마다 원화 금액(정수 글) */
  values: readonly string[]
}

/**
 * 재무의 달별 쌓인 막대(03-flows 13 "월간 비용 나눠 보기", 03-decisions 13-211). 달마다 칸을 아래부터 `parts` 차례로 쌓고, 막대 위에 합계,
 * 막대 아래에 달 · 부르는 쪽 칸(`below` — 전월 대비 따위)만 적는다. 칸마다 이름 · 금액은 적지 않는다 — 범례는 머리에 한 번(03-decisions 13-247 ③,
 * 리뷰 R-182). 막대 위 합계는 만 원 단위 소수 첫째 자리(`manWon`), 원 단위 전체는 title(13-380, 리뷰 R-312). 막대는 그림(`aria-hidden`)이고, 칸 나눔은 그림 칸 이름(`label`)과 상세 화면이 말한다.
 * 좁은 폭에서는 이 칸 안에서만 가로로 민다(Modern Web Guidance responsive-table — 초점을 받는 `role="region"`). 칸 하나의 최소 폭은 4.5rem 이라
 * 사이드바를 편 1280px(차트 폭 942px)에서 12칸이 넘치지 않고, 그보다 좁으면 처음 보일 때 이번 달 칸에서 시작한다(리뷰 R-141, `StackScrollNow`).
 */
export function FinStack({ label, periods, parts, below, missing, missingText, legend = true, monthText, detail }: {
  /** 그림 칸의 이름 */
  label: string
  periods: readonly string[]
  parts: readonly StackPart[]
  below?: (i: number) => ReactNode
  /**
   * 기록이 시작되기 전 달(03-decisions 13-233 ①) — 칸 수는 그대로 두고, 그 달은 합계 · 막대 · 금액을 그리지 않고 칸 아래에 `missingText`
   * ("기록 없음")만 적는다. 기록이 있고 0 인 달은 지금처럼 "₩0"
   */
  missing?: (i: number) => boolean
  missingText?: string
  /** 머리 범례 — 범례를 금액과 함께 따로 그리는 곳(대시보드 월간 비용 카드)은 false */
  legend?: boolean
  /** 막대 아래 달 글 — 없으면 "YYYY/MM" */
  monthText?: (period: string) => string
  /**
   * 그 달의 구간별 금액 · 전월 대비 글(대시보드 월간 비용 카드, 리뷰 R-337) — 칸의 `title` 과, 화면 읽기 프로그램이 읽는 숨은 글로 둔다
   * (listitem 에는 aria-label 을 달지 않는다 — Modern Web Guidance accessibility)
   */
  detail?: (i: number) => string
}) {
  const totals = periods.map((_, i) => parts.reduce((s, p) => s + BigInt(p.values[i] ?? '0'), 0n))
  const max = totals.reduce((m, v) => (v > m ? v : m), 0n)
  // 막대 높이(천분율) — 가장 큰 달이 칸을 채운다. 0 인 달은 막대가 없다
  const height = (v: bigint) => (max === 0n ? 0 : Number((v * 1000n) / max) / 10)
  return (
    <>
      {legend && (
        <ul className="fin__legend fin-stack__legend" aria-hidden="true">
          {parts.map((p) => (
            <li key={p.key}><span className={`fin__swatch fin-line__tone--${p.tone}`} /><span className="fin__legend-name">{p.label}</span></li>
          ))}
        </ul>
      )}
      <div className="fin__chart fin-stack" role="region" aria-label={label} tabIndex={0}>
        <ol className="fin-stack__cols" style={{ gridTemplateColumns: `repeat(${periods.length}, minmax(4.5rem, 1fr))` }}>
          {periods.map((period, i) => missing?.(i) ? (
            // 기록 없는 달 — 칸 자리만 지키고(달 이름 줄이 옆 칸과 같은 높이), 글은 "YYYY/MM 기록 없음" 으로 읽힌다. 이름은 보이는 글이
            // 정하고(listitem 에 aria-label 을 달지 않는다 — Modern Web Guidance accessibility), 마우스를 올리면 같은 글을 title 로
            <li key={period} className="fin-stack__col fin-stack__col--none" title={`${showDate(period)} ${missingText ?? ''}`}>
              <span className="fin-stack__total" aria-hidden="true">{'\u00a0'}</span>
              <span className="fin-stack__area" aria-hidden="true" />
              <span className="fin__month">{monthText ? monthText(period) : showDate(period)}</span>
              <span className="fin-stack__none">{missingText}</span>
            </li>
          ) : (
            <li key={period} className={i === periods.length - 1 ? 'fin-stack__col fin-stack__col--now' : 'fin-stack__col'} title={detail?.(i)}>
              {/* 합계는 만 원 단위 소수 첫째 자리, 원 단위 전체는 title(03-decisions 13-380 ② · ③, 리뷰 R-312) */}
              <span className="fin-stack__total" title={detail ? undefined : won(totals[i]!)}>{manWon(totals[i]!)}</span>
              {detail && <span className="sr-only">{detail(i)}</span>}
              <span className="fin-stack__area" aria-hidden="true">
                <span className="fin-stack__bar" style={{ blockSize: `${height(totals[i]!)}%` }}>
                  {parts.filter((p) => BigInt(p.values[i] ?? '0') > 0n).map((p) => (
                    <span key={p.key} className={`fin-stack__seg fin-line__fill--${p.tone}`} style={{ flexGrow: Number(p.values[i]) }} />
                  ))}
                </span>
              </span>
              <span className="fin__month">{monthText ? monthText(period) : showDate(period)}</span>
              {below?.(i)}
            </li>
          ))}
        </ol>
        <StackScrollNow />
      </div>
    </>
  )
}
