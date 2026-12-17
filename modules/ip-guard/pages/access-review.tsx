'use client'

import { CheckRecord } from '@/core/ui/check-dialog'
import { showDate } from '@/core/ui/date'
import { ko } from '../locales/ko'

const t = ko.access

/**
 * 미확인 줄 끝 "확인"(03-flows 30 "확인") — 로그 점검(13-241)과 같은 창 조각. 결과는 "업무 승인됨 · 이상 있음", 메모는 이상 있음이면 필수.
 * 임직원 · 자산 상세 어느 쪽에서 해도 같은 기록을 고친다.
 */
export function AccessReview({ id, at, today, me }: { id: string; at: string; today: string; me: string }) {
  return (
    <CheckRecord
      label={t.reviewOpen} buttonClass="btn btn--sm access-table__open"
      title={`${t.reviewTitle} · ${showDate(at, { time: true })}`} today={today} me={me}
      url={`/api/ip-guard/access-location/${id}/review`} resultWords={t.reviewResult}
      autoWords={(day, who) => `확인일 ${day} · 확인자 ${who} (자동 입력)`}
    />
  )
}
