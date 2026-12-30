import Link from 'next/link'
import { countText } from '@/core/domain/money-view'

/**
 * 대시보드 "오늘 할 일" 카드 하나(screens.md "대시보드", 시안 Ex01). 카드의 값은 그 일을 가진 모듈이 `today` 등록으로
 * 돌려주고(04-architecture, R-308), 모양만 여기서 같이 쓴다 — 급한 둘(분실 자산 · 초기화 필요)은 의미색이다(design-system "의미색").
 * **숫자 아래 보조 설명 한 줄은 늘 있다**(2026-11-25, 03-decisions ⑩ S-16) — 0 일 때도 무엇을 세는지 적는다.
 * 카드 전체가 그 목록으로 가는 링크다 — "목록 보기 →" 글은 두지 않는다(03-decisions 13-247, R-182).
 */
export function TodayCard({ tone, label, count, sub, href, numWarn = false, title }: {
  tone: 'danger' | 'warn' | null
  label: string
  count: number
  /** 숫자 아래 한 줄 — "조사 시작 전 1" 같은 보조 설명. 비울 수 없다 */
  sub: string
  href: string
  /** 무채색 카드에서 **숫자만** 주황(정기 점검의 기한 지남 — 03-flows 26 "대시보드", 13-249 ⑥). 원 바탕은 그대로 */
  numWarn?: boolean
  /** 세는 기준 — 정기 점검 원(13-326 ③ "기준은 title"). 화면 글이 아니라 title */
  title?: string
}) {
  // 인포그래픽형(03-decisions 13-226, 기준 그림 `mockup/dashboard-info-1210/`) — 원 안의 큰 숫자와 오른쪽의 이름 · 보조 줄. 0 은 회색 원.
  // 색은 지금처럼 급한 둘만(screens "대시보드" — 의미색은 분실 자산 · 초기화 필요)
  const look = count === 0 ? 'zero' : tone
  return (
    // 이름은 따로 주지 않는다 — 읽히는 이름이 보이는 글(숫자 · 이름 · 보조 줄) 그대로다(WCAG 2.5.3, 13-298 ⑥ · 리뷰 R-252)
    <Link href={href} className={`today-card${look ? ` today-card--${look}` : ''}`} title={title}>
      {/* 네 자리부터 16px · 쉼표(13-401 ③ · R-354) — 28px 그대로면 56px 원을 벗어난다. 원의 크기 · 색은 같다 */}
      <strong className={['today-card__num', numWarn && count > 0 ? 'is-warn' : '', count >= 1000 ? 'is-long' : ''].filter(Boolean).join(' ')}>
        {countText(count)}
      </strong>
      <div className="today-card__text">
        <h3 className="today-card__label">{label}</h3>
        <p className="today-card__sub">{sub}</p>
      </div>
    </Link>
  )
}
