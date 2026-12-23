import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { peopleHref } from '@/core/ui/links'
import { countExternalEnded } from '../service'
import { ko } from '../locales/ko'

/**
 * 오늘 할 일 "외부 인력 종료 n명"(03-flows 39, 03-decisions 13-300 · 리뷰 R-254) — 종료 예정일이 지난 퇴사 전 외부 인력.
 * `directory` 수정 권한에만(service 가 null), 0 이면 그리지 않는다. 무채색 원에 숫자만 주황(디자인 합의). 누르면 그 사람들만 보이는 목록.
 */
export default async function TodayExternal({ ctx, locale }: PanelProps) {
  const n = await countExternalEnded(ctx)
  if (!n) return null
  return (
    <TodayCard
      tone={null} numWarn label={ko.todayExternal} count={n} sub={ko.todayExternalSub}
      href={peopleHref(locale, { status: 'EXTERNAL_ENDED' })}
    />
  )
}
