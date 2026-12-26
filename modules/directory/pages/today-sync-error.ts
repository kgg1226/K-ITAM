import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { listFailingSyncs } from '../service'
import { ko } from '../locales/ko'

/** 외부 연동 오류 줄의 "교육" · "서약" · "임직원"(13-376 ⑤) — 수집 실패가 2일을 넘은 연동. 최고 관리자 · 기능 켜짐일 때만 */
export default async function todaySyncError({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  const kinds = await listFailingSyncs(ctx)
  return kinds.map((k) => ({ label: ko.todaySyncError[k], count: 1, sub: '', href: `/${locale}/settings#integrations` }))
}
