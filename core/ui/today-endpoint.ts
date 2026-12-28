import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { assetListHref } from '@/core/ui/links'
import { countNoncompliant, endpointConfigured } from '@/core/app/endpoint/read'
import { endpointText as t } from '@/core/locales/ko'

/**
 * 오늘 할 일 "보안 미준수 n대"(확인 필요 구역 — 13-376 ②, 13-278 ④ · R-231). 연동하지 않은 설치처는 빈 배열. 누르면 자산 목록 `?security=fail`.
 * 수집 실패는 항목이 아니라 외부 연동 오류 표시(`today-integration-error` — 외부 연동 상태 한 틀, R-314)
 */
export default async function todayEndpoint({ locale }: PanelProps): Promise<TodayItem[]> {
  if (!endpointConfigured()) return []
  const n = await countNoncompliant()
  return [{ numWarn: true, label: t.todayLabel, count: n, sub: t.todaySub, href: assetListHref(locale, { security: 'fail' }) }]
}
