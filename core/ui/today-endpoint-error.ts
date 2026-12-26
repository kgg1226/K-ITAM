import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { canSeeEndpointIntegration, endpointConfigured, endpointIntegration } from '@/core/app/endpoint/read'
import { endpointText as t } from '@/core/locales/ko'

/**
 * 외부 연동 오류 줄의 "PC 보안"(13-376 ⑤) — 수집 실패가 2일을 넘었을 때(예전 "PC 보안 상태 수집 실패" 원과 같은 조건). 최고 관리자만
 */
export default async function todayEndpointError({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  if (!endpointConfigured() || !canSeeEndpointIntegration(ctx)) return []
  const integ = await endpointIntegration()
  return integ.state === 'FAILING' && integ.warn
    ? [{ label: t.failTodayName, count: integ.days, sub: '', href: `/${locale}/settings#integrations` }]
    : []
}
