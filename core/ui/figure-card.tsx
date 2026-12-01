import Link from 'next/link'
import type { ReactNode } from 'react'

/**
 * 대시보드 카드 줄의 카드 하나(screens.md "대시보드" 카드 줄, 03-decisions 13-102, 기준 그림 U3). 카드는 그 숫자를 가진 모듈이
 * 조각(`dashboard.cards`)으로 그리고 모양만 여기서 같이 쓴다. **카드 이름에 무엇을 센 것인지 적는다**(13-68) — "하드웨어 자산" ·
 * "소프트웨어 월 환산". 큰 숫자를 누르면 그 목록으로 간다(screens.md "숫자를 누르면 해당 필터가 걸린 목록으로").
 * 아래 줄은 둘까지 — 분류별 대수 · 기간 · 가까운 갱신. 숫자는 단위를 붙여 넘긴다("128대" · "₩766,333" · "2건").
 */
export function FigureCard({ label, value, href, lines = [] }: {
  label: string
  value: string
  href?: string
  lines?: ReactNode[]
}) {
  return (
    <section className="figure-card" aria-label={label}>
      <h2 className="figure-card__label">{label}</h2>
      <strong className="figure-card__num">{href ? <Link href={href}>{value}</Link> : value}</strong>
      {lines.map((l, i) => <p key={i} className="figure-card__line">{l}</p>)}
    </section>
  )
}
