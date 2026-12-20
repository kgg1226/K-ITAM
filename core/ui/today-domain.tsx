import type { PanelProps } from '@/core/slots'
import { TodayCard } from '@/core/ui/today-card'
import { assetListHref } from '@/core/ui/links'
import { countDomainFailed } from '@/core/app/domain-check/read'
import { domainCheckText as t } from '@/core/locales/ko'

/**
 * 오늘 할 일 "자동 확인 실패 n건"(→ 자산 목록 `?domain=fail`, 03-flows 33 · 리뷰 R-237). 사흘 이상 실패한 도메인 · 인증서 자산.
 * 0 이면 그리지 않는다. 무채색 원 — 7일 넘은 것이 있으면 숫자만 주황.
 */
export default async function TodayDomain({ locale }: PanelProps) {
  const { count, warn } = await countDomainFailed()
  if (count === 0) return null
  return <TodayCard tone={null} numWarn={warn} label={t.todayLabel} count={count} sub={t.todaySub} href={assetListHref(locale, { domain: 'fail' })} />
}
