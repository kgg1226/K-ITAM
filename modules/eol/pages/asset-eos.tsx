import type { PanelProps } from '@/core/slots'
import { EndDateRow, EndDay } from '@/modules/lifecycle/ui'
import { getAssetEos } from '../service'
import { ko } from '../locales/ko'

/**
 * 자산 상세 "끝나는 날" 의 보안 지원 종료 줄(조각 자리 `asset.endDates`, screens.md "끝나는 날", 03-decisions 13-97 · 리뷰 R-52).
 * 자산 원장(lifecycle, 층 1)은 이 모듈(층 2)을 읽을 수 없어 이 모듈이 그린다. 모양은 lifecycle 의 다른 두 줄과 같은 조각(`EndDateRow`)이다.
 * OS 가 비었거나 종료일을 모으기 전이면 "—" 와 그 까닭을 둔다.
 */
export default async function AssetEos({ ctx, subjectId }: PanelProps) {
  if (!subjectId) return null
  const e = await getAssetEos(ctx, subjectId)
  const none = e.state === 'NO_OS' ? ko.endNoOs : e.state === 'NOT_COLLECTED' ? ko.notCollected : undefined
  return (
    <EndDateRow id="end-eos" label={ko.endLabel} help={ko.endHelp}>
      <EndDay day={e.eolDate} longPast={ko.endLongPast} none={none} />
      {e.editionGuessed && <small className="end-dates__none">{ko.editionGuessed}</small>}
    </EndDateRow>
  )
}
