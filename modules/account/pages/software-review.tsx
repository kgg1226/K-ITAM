// 소프트웨어 상세 머리의 "보안 검토" 한 조각(03-flows 35, 03-decisions 13-285 ① · 리뷰 R-239, 기준 그림 `saas-review-1218`).
// 승인은 무채색, 조건부 · 보류 · 기록 없음은 주황. 문서가 있으면 날짜가 다운로드 링크(계약 첨부와 같은 방식). 조건 내용은 적지 않는다.
import { showDate } from '@/core/ui/date'
import type { SoftwareReviewDto } from '../dto'
import { ko } from '../locales/ko'

export function SoftwareReviewMark({ softwareId, review }: { softwareId: string; review: SoftwareReviewDto | null }) {
  if (!review) return <span className="sw-review is-warn" data-review="none">{ko.swReviewNone}</span>
  const day = showDate(review.day)
  const warn = review.result !== 'APPROVED'
  return (
    <span className={warn ? 'sw-review is-warn' : 'sw-review'} data-review={review.result}>
      {ko.swReviewLabel}{' '}
      {review.hasFile
        ? <a className="num" href={`/api/account/software/${softwareId}/reviews/${review.id}`} title={ko.swReviewFileTitle(day)} download>{day}</a>
        : <span className="num">{day}</span>}
      {' · '}{ko.swReviewResult[review.result]}
    </span>
  )
}

/** 목록 "보안 검토" 선택 칸의 이름 · 값 */
export const SOFTWARE_REVIEW_WORDS = { filter: ko.swReviewFilter, values: ko.swReviewFilterValues, record: ko.swReviewRecord, sentence: ko.swReviewSentence } as const
