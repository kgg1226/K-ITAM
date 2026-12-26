import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { cloudCheckHref } from '@/core/ui/links'
import { canSeeCloudCheck, countCloudTodo } from '@/core/app/cloud/read'
import { cloudText as t } from '@/core/locales/ko'

/** 오늘 할 일 "클라우드 목록 확인 n건"(확인 필요 구역 — 13-376 ②, 13-280 ④ · R-233). 볼 수 없는 사람은 빈 배열 */
export default async function todayCloud({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  if (!canSeeCloudCheck(ctx)) return []
  const n = await countCloudTodo()
  return [{ numWarn: true, label: t.todayLabel, count: n, sub: t.todaySub, href: cloudCheckHref(locale) }]
}
