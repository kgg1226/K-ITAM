import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { canSeeSecurityUpdate, securityUpdateLate } from '@/core/app/release/read'
import { releaseText as t } from '@/core/locales/ko'

/**
 * 오늘 할 일 "보안 업데이트 미적용"(03-decisions 13-315 ③ · 리뷰 R-267, screens 대시보드) — 보안 수정이 든 새 버전이 공개된 지 7일이
 * 넘었는데 설치 버전이 그보다 낮으면 최고 관리자에게 무채색 원 하나(n = 공개 뒤 날수). 누르면 관리자 설정 머리의 업데이트 확인 줄.
 */
export default async function TodayRelease({ ctx, locale }: PanelProps) {
  if (!canSeeSecurityUpdate(ctx)) return null
  const late = await securityUpdateLate()
  if (!late) return null
  return <TodayCard tone={null} label={t.todayLabel} count={late.days} sub={t.todaySub(late.version, late.days)} href={`/${locale}/settings/admin#update-check`} />
}
