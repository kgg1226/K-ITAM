import Link from 'next/link'
import { common } from '@/core/locales/ko'

/**
 * 주소 조건 결과 문장(13-356 ③ · 리뷰 R-270) — 직무 분리 보완 검토 "보기 →" 로 연 화면의 "퇴사 처리만 · 2026년 하반기 · n건".
 * 날짜 범위는 `title`, 끝에 회색 "조건 해제"(주소 조건만 풀고 화면 필터 값은 그대로 — 부르는 쪽이 주소를 만든다)
 */
export function WorkCondition({ text, title, clearHref }: { text: string; title?: string; clearHref: string }) {
  return (
    <p className="filter-sentence work-condition">
      <span title={title}>{text}</span>{' '}
      <Link href={clearHref} className="work-condition__clear">{common.workConditionClear}</Link>
    </p>
  )
}
