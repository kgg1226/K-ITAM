import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { canSeeCloudIntegration, cloudIntegration } from '@/core/app/cloud/read'
import { cloudText as t } from '@/core/locales/ko'

/** 외부 연동 오류 줄의 "클라우드"(13-376 ⑤) — 대조 실패가 2일을 넘었을 때(예전 "클라우드 목록 대조 실패" 원과 같은 조건) */
export default async function todayCloudError({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  if (!canSeeCloudIntegration(ctx)) return []
  const integ = await cloudIntegration()
  return integ?.state === 'FAILING' && integ.warn
    ? [{ label: t.failTodayName, count: integ.days, sub: '', href: `/${locale}/settings#integrations` }]
    : []
}
