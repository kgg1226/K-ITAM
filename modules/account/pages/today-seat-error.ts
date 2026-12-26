import type { PanelProps } from '@/core/slots'
import type { TodayItem } from '@/core/domain/today'
import { listFailingSeatSyncs } from '../service'
import { ko } from '../locales/ko'

/** 외부 연동 오류 줄의 "업무 도구"(13-376 ⑤) — 수집 실패가 2일을 넘었을 때. 최고 관리자 · 기능 켜짐일 때만(외부 연동 줄과 같은 판정) */
export default async function todaySeatError({ ctx, locale }: PanelProps): Promise<TodayItem[]> {
  return (await listFailingSeatSyncs(ctx)).length > 0 ? [{ label: ko.todayItems.seatError, count: 1, sub: '', href: `/${locale}/settings#integrations` }] : []
}
