import Link from 'next/link'
import type { ReactNode } from 'react'
import { common } from '@/core/locales/ko'

/**
 * 대시보드 "오늘 할 일" 카드 하나(screens.md "대시보드", 시안 `Main.png`). 카드는 그 일을 가진 모듈이 조각(`dashboard.today`)으로
 * 그리고, 모양만 여기서 같이 쓴다 — 급한 둘(분실 자산 · 초기화 필요)은 의미색이다(design-system "의미색").
 */
export function TodayCard({ tone, label, count, sub, href }: {
  tone: 'danger' | 'warn' | null
  label: string
  count: number
  /** 숫자 아래 한 줄 — "조사 시작 전 1" 같은 보조 정보 */
  sub: ReactNode
  href: string
}) {
  return (
    <section className={`today-card${tone ? ` today-card--${tone}` : ''}`} aria-label={label}>
      <h2 className="today-card__label">{label}</h2>
      <strong className="today-card__num">{count}</strong>
      <p className="today-card__sub">
        {sub}
        {sub ? ' · ' : null}
        <Link href={href}>{common.todayMore} →</Link>
      </p>
    </section>
  )
}
