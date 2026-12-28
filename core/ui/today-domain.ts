import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { assetListHref } from '@/core/ui/links'
import { countDomainFailed } from '@/core/app/domain-check/read'
import { domainCheckText as t } from '@/core/locales/ko'

/** 오늘 할 일 "자동 확인 실패 n건"(확인 필요 구역 — 13-376 ②). 7일 넘게 실패한 자산이 있으면 숫자만 주황. 누르면 자산 목록 `?domain=fail`.
 * 자동 확인 기록이 없는 설치처는 빈 배열. 볼 수 있는 사람은 링크 대상(자산 목록)과 같다(등록 `can: canReadAsset`) */
export default async function todayDomain({ locale }: PanelProps): Promise<TodayItem[]> {
  const n = await countDomainFailed()
  if (!n) return []
  const { count, warn } = n
  return [{ numWarn: warn, label: t.todayLabel, count, sub: t.todaySub, href: assetListHref(locale, { domain: 'fail' }) }]
}
