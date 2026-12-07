'use client'

import { useState } from 'react'
import { DateInput } from '@/core/ui/date-input'
import { useAcquiredOnReport } from '@/core/ui/asset-new-bridge'
import { ko } from '../locales/ko'

/**
 * 자산 등록 칸 안의 "취득일" 날짜 칸(조각 `asset.new`, 03-decisions 13-198 · 리뷰 R-112). 적은 날을 **`extra.cost` 숨은 칸**에 실어 둔다 — 등록 칸
 * (lifecycle)은 이 칸을 열어 보지 않고 함께 보내며, 자산을 만든 같은 트랜잭션에서 cost 의 갈고리가 개별 취득일로 쓴다. 적은 날은 등록 칸에도
 * 알린다(`AcquiredOnBridge`) — 분류 · 취득일이 모두 있으면 내용연수 만료를 미리 채운다.
 */
export function AcquiredOnField() {
  const [day, setDay] = useState('')
  const report = useAcquiredOnReport()
  return (
    <div>
      <label htmlFor="acquiredOn">{ko.assetNew.acquiredOn}</label>
      <DateInput id="acquiredOn" value={day} onChange={(iso) => { setDay(iso); report(iso) }} />
      <input type="hidden" name="extra.cost" value={JSON.stringify({ purchasedAt: day })} />
    </div>
  )
}
