import Link from 'next/link'
import { common } from '@/core/locales/ko'

/**
 * 대시보드 "오늘 할 일" 카드 하나(screens.md "대시보드", 시안 Ex01). 카드는 그 일을 가진 모듈이 조각(`dashboard.today`)으로
 * 그리고, 모양만 여기서 같이 쓴다 — 급한 둘(분실 자산 · 초기화 필요)은 의미색이다(design-system "의미색").
 * **숫자 아래 보조 설명 한 줄 + "목록 보기" 는 늘 있다**(2026-11-25, 03-decisions ⑩ S-16) — 0 일 때도 무엇을 세는지 적는다.
 */
export function TodayCard({ tone, label, count, sub, href }: {
  tone: 'danger' | 'warn' | null
  label: string
  count: number
  /** 숫자 아래 한 줄 — "조사 시작 전 1" 같은 보조 설명. 비울 수 없다 */
  sub: string
  href: string
}) {
  // 인포그래픽형(03-decisions 13-226, 기준 그림 `mockup/dashboard-info-1210/`) — 원 안의 큰 숫자와 오른쪽의 이름 · 보조 줄. 0 은 회색 원.
  // 색은 지금처럼 급한 둘만(screens "대시보드" — 의미색은 분실 자산 · 초기화 필요), "목록 보기 →" 는 보조 줄 끝에 그대로 둔다(S-16)
  const look = count === 0 ? 'zero' : tone
  return (
    <section className={`today-card${look ? ` today-card--${look}` : ''}`} aria-label={label}>
      <strong className="today-card__num">{count}</strong>
      <div className="today-card__text">
        <h2 className="today-card__label">{label}</h2>
        <p className="today-card__sub">
          {/* 줄이 바뀌면 구분점이 "목록 보기 →" 와 함께 다음 줄로 넘어간다 — 줄 끝에 "·" 가 홀로 남지 않게(리뷰 R-145) */}
          {sub}{' '}<span className="today-card__more">· <Link href={href}>{common.todayMore} →</Link></span>
        </p>
      </div>
    </section>
  )
}
