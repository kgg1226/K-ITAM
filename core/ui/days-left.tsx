import { daysLeftText } from '@/core/domain/day'

/**
 * 사건의 말을 뺀 남은 날(03-decisions 13-224) — 보이는 글자는 "31일 전" · "오늘" · "31일 지남", 화면 읽기 프로그램은
 * "갱신 31일 전" 처럼 사건의 말이 있는 꼴을 읽는다. 열 이름 · 줄 이름이 이미 무엇이 끝나는지 말하는 곳만 쓴다
 * (소프트웨어 목록 갱신일 열 · 자산 상세 끝나는 날 줄).
 *
 * 숨은 글은 `.sr-only` 로 둔다 — 역할 없는 `span` 의 `aria-label` 은 읽히지 않는다(Modern Web Guidance "accessibility").
 * 보이는 글은 `aria-hidden` 으로 감춰 두 번 읽히지 않게 한다. 색(`dday d0~d3`)은 부르는 쪽의 감싸는 요소가 준다.
 */
export function DaysLeftBare({ event, days, longPast = '' }: { event: string; days: number | null; longPast?: string }) {
  if (days === null) return null
  return (
    <>
      <span aria-hidden="true">{daysLeftText(event, days, longPast, 'bare')}</span>
      <span className="sr-only">{daysLeftText(event, days, longPast)}</span>
    </>
  )
}
