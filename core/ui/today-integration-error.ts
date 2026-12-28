import type { PanelProps } from '@/core/slots'
import { integrationsOf } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { failingNames } from '@/core/domain/integration'

/**
 * 오늘 할 일 맨 아래 외부 연동 오류 표시(13-376 ⑤ · 13-383 ④ · 리뷰 R-314) — 외부 연동 상태 한 틀(`integrationsOf`)에서 실패가 2일을 넘은
 * 연결만, 실패가 오래된 순서로. 연결마다 따로 두던 오류 로더 넷을 대신한다. 볼 수 없는 연결은 한 틀이 빼 둔다(최고 관리자만)
 */
export default async function todayIntegrationError({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const names = failingNames(await integrationsOf(ctx))
  return names.map((label) => ({ label, count: 1, sub: '', href: `/${locale}/settings/admin/integrations` }))
}
