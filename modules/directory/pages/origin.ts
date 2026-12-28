// 서약일 · 교육 이수일의 출처 title(03-flows 34 "출처 표시" · 03-decisions 13-290 ③ · 리뷰 R-244).
// 화면에 따로 칸을 두지 않고 값의 title 에만 — 자동 수집 · 가져오기 · 첨부 파일 이름.
import type { RecordOriginDto } from '../dto'
import { ko } from '../locales/ko'
import { showDate } from '@/core/ui/date'

export function originTitle(o: RecordOriginDto | null | undefined): string | undefined {
  if (!o) return undefined
  if (o.source === 'SYNC') return ko.originSync(ko.syncProvider[o.provider ?? ''] ?? o.provider ?? '', showDate(o.at, { time: true }))
  if (o.source === 'IMPORT') return ko.originImport(showDate(o.at))
  return o.filename ? ko.originFile(o.filename) : undefined
}
