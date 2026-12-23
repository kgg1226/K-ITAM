import { showDate } from '@/core/ui/date'
import type { SoftwareSeatAutoDto } from '../dto'
import { ko } from '../locales/ko'

/**
 * 소프트웨어 상세 머리 요약 줄의 할당 수 옆 회색 "자동" 태그(03-decisions 13-351 ②). `title` 은 할당 줄 "자동" 태그와 같은
 * "공급자 연동 · 마지막 수집 시각"
 */
export function SoftwareSeatAuto({ auto }: { auto: SoftwareSeatAutoDto | null }) {
  if (!auto) return null
  const at = auto.syncedAt ? showDate(auto.syncedAt, { time: true }) : null
  return <span className="tag tag--quiet sd-kpi__auto" title={ko.seatAutoTitle(ko.seatProvider[auto.provider], at)}>{ko.seatAuto}</span>
}
