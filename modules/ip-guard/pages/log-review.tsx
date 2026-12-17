'use client'

import { useId } from 'react'
import { showDate } from '@/core/ui/date'
import { CheckRecord } from '@/core/ui/check-dialog'
import type { LogReviewDto } from '../dto'
import { monthNumber } from '../rules'
import { ko } from '../locales/ko'

/**
 * 로그인 이력 상단의 점검 한 줄(screens "로그인 이력" 점검 한 줄, 03-flows 25, 03-decisions 13-241, 기준 그림 `log-review-1215/`).
 * 점검 전 "n월분 점검 · 미완료" + 버튼, 점검 뒤 "n월분 점검 · yyyy/mm/dd · 결과 · 점검자"(이상 있음이면 결과만 주황).
 * 창은 정기 점검 탭(03-flows 26)과 같은 core 조각이다(13-249 ④). 저장한 기록은 고칠 수 없어 저장 뒤에는 버튼이 없다.
 * 정기 점검 탭의 로그 점검 줄과 같은 기록이다(13-249 ⑤).
 */
export function LogReviewLine({ data, today, me }: { data: LogReviewDto; today: string; me: string }) {
  const id = useId()
  const n = monthNumber(data.month)
  const r = data.review
  return (
    <section className="log-review" aria-labelledby={`${id}-title`}>
      <p className="log-review__line">
        <b id={`${id}-title`} className="log-review__title">{ko.reviewTitle}</b>
        <span className="log-review__state">
          {ko.reviewMonth(n)}
          {r ? (
            <>
              {' · '}<span className="num">{showDate(r.reviewedAt)}</span>
              {' · '}<span className={r.result === 'ISSUE' ? 'log-review__issue' : undefined}>{ko.logReviewResult[r.result]}</span>
              {' · '}{r.reviewer}
            </>
          ) : <>{' · '}{ko.reviewPending}</>}
        </span>
      </p>
      {!r && (
        <CheckRecord
          label={ko.reviewOpen} buttonClass="btn btn--primary btn--sm log-review__open"
          title={ko.reviewDialogTitle(n)} today={today} me={me} url="/api/ip-guard/log-review"
        />
      )}
    </section>
  )
}
