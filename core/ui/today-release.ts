import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { canSeeSecurityUpdate, securityUpdateLate } from '@/core/app/release/read'
import { releaseText as t } from '@/core/locales/ko'
import { APP_VERSION } from '@/core/infra/app-version'

/**
 * 오늘 할 일 "보안 업데이트 미적용"(조치 필요 구역 — 13-376 ②, 13-315 ③ · R-267) — 보안 수정이 든 새 버전이 공개된 지 7일이 넘었는데
 * 설치 버전이 그보다 낮으면 최고 관리자에게(n = 공개 뒤 날수). 누르면 관리자 설정 머리의 업데이트 확인 줄
 */
export default async function todayRelease({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  if (!canSeeSecurityUpdate(ctx)) return []
  const late = await securityUpdateLate()
  const href = `/${locale}/settings/admin/integrations#update-check`
  // 늦은 보안 업데이트가 없어도 0건으로 보인다(13-377) — 부가 설명은 설치 버전
  return [late ? { label: t.todayLabel, count: late.days, sub: t.todaySub(late.version, late.days), href } : { label: t.todayLabel, count: 0, sub: t.todayNone(APP_VERSION), href }]
}
