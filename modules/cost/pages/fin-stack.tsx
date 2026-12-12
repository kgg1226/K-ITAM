import type { ReactNode } from 'react'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { StackScrollNow } from './stack-scroll-now'

export type StackPart = {
  key: string
  /** 범례와 칸 금액 앞에 적는 이름 — 색만으로 가르지 않는다 */
  label: string
  /**
   * 칸 색 — 결제 주기는 비용 막대 색 `'paid'`(월 결제) · `'accrued'`(연 결제 월분), 그 밖의 몫은 범주색 차례 1 ~ 6(`fin-line__fill--n`).
   * 결제 주기에 범주색을 쓰면 같은 화면의 팀 선(범주색)과 색이 두 뜻이 된다(design-system "차트", 리뷰 R-146)
   */
  tone: number | 'paid' | 'accrued'
  /** 달마다 원화 금액(정수 글) */
  values: readonly string[]
}

/**
 * 재무의 달별 쌓인 막대(03-flows 13 "월간 비용 나눠 보기", 03-decisions 13-211). 달마다 칸을 아래부터 `parts` 차례로 쌓고, 막대 위에 합계,
 * 막대 아래에 달 · 부르는 쪽 칸(`below` — 전월 대비 따위) · **칸마다 이름과 금액**을 글로 적는다. 칸 안에 금액을 넣으면 낮은 칸에서 글이 잘리므로
 * 막대는 그림(`aria-hidden`)으로만 두고 글은 막대 아래 목록에 둔다 — 화면 읽기 프로그램은 그 글을 읽는다.
 * 좁은 폭에서는 이 칸 안에서만 가로로 민다(Modern Web Guidance responsive-table — 초점을 받는 `role="region"`). 칸 하나의 최소 폭은 4.5rem 이라
 * 사이드바를 편 1280px(차트 폭 942px)에서 12칸이 넘치지 않고, 그보다 좁으면 처음 보일 때 이번 달 칸에서 시작한다(리뷰 R-141, `StackScrollNow`).
 */
export function FinStack({ label, periods, parts, below }: {
  /** 그림 칸의 이름 */
  label: string
  periods: readonly string[]
  parts: readonly StackPart[]
  below?: (i: number) => ReactNode
}) {
  const totals = periods.map((_, i) => parts.reduce((s, p) => s + BigInt(p.values[i] ?? '0'), 0n))
  const max = totals.reduce((m, v) => (v > m ? v : m), 0n)
  // 막대 높이(천분율) — 가장 큰 달이 칸을 채운다. 0 인 달은 막대가 없다
  const height = (v: bigint) => (max === 0n ? 0 : Number((v * 1000n) / max) / 10)
  return (
    <>
      <ul className="fin__legend fin-stack__legend" aria-hidden="true">
        {parts.map((p) => (
          <li key={p.key}><span className={`fin__swatch fin-line__tone--${p.tone}`} /><span className="fin__legend-name">{p.label}</span></li>
        ))}
      </ul>
      <div className="fin__chart fin-stack" role="region" aria-label={label} tabIndex={0}>
        <ol className="fin-stack__cols" style={{ gridTemplateColumns: `repeat(${periods.length}, minmax(4.5rem, 1fr))` }}>
          {periods.map((period, i) => (
            <li key={period} className={i === periods.length - 1 ? 'fin-stack__col fin-stack__col--now' : 'fin-stack__col'}>
              <span className="fin-stack__total">{won(totals[i]!.toString())}</span>
              <span className="fin-stack__area" aria-hidden="true">
                <span className="fin-stack__bar" style={{ blockSize: `${height(totals[i]!)}%` }}>
                  {parts.filter((p) => BigInt(p.values[i] ?? '0') > 0n).map((p) => (
                    <span key={p.key} className={`fin-stack__seg fin-line__fill--${p.tone}`} style={{ flexGrow: Number(p.values[i]) }} />
                  ))}
                </span>
              </span>
              <span className="fin__month">{showDate(period)}</span>
              {below?.(i)}
              <dl className="fin-stack__parts">
                {parts.map((p) => (
                  <div key={p.key}>
                    <dt><span className={`fin__swatch fin-line__tone--${p.tone}`} aria-hidden="true" />{p.label}</dt>
                    <dd>{won(p.values[i] ?? '0')}</dd>
                  </div>
                ))}
              </dl>
            </li>
          ))}
        </ol>
        <StackScrollNow />
      </div>
    </>
  )
}
