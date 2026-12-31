'use client'

import { useEffect, useState } from 'react'
import { DateInput } from '@/core/ui/date-input'
import { useAcquiredOnReport, useAssetNewFieldError } from '@/core/ui/asset-new-bridge'
import { ko } from '../locales/ko'

/**
 * 자산 등록 칸 안의 "취득일" 날짜 칸과 "구매가(원)" 칸(조각 `asset.new`, 03-decisions 13-198 · 13-407 ① · 리뷰 R-112 · R-360). 적은 값을
 * **`extra.cost` 숨은 칸**에 실어 둔다 — 등록 칸(lifecycle)은 이 칸을 열어 보지 않고 함께 보내며, 자산을 만든 같은 트랜잭션에서 cost 의 갈고리가
 * 개별 구매 정보로 쓴다. 적은 날은 등록 칸에도 알린다(`AcquiredOnBridge`) — 분류 · 취득일이 모두 있으면 내용연수 만료를 미리 채운다.
 * 두 칸은 등록 칸의 격자에 바로 놓인다(조각 상자는 `display: contents`). 구매가는 숫자 자판, 입력 중에는 쉼표를 넣지 않는다(screens/cost).
 */
export function AcquiredOnField() {
  const [day, setDay] = useState('')
  const [price, setPrice] = useState('')
  const report = useAcquiredOnReport()
  // 등록이 취득일 때문에 거절되면(미래 날짜 · 없는 날, 13-427 · R-384) 이 칸에 aria-invalid · 오류 줄을 잇고 초점을 옮긴다. 고치기 시작하면 끈다
  const err = useAssetNewFieldError()
  const mine = err.field === 'purchasedAt'
  const [fixedAt, setFixedAt] = useState(0)
  const invalid = mine && fixedAt !== err.seq
  useEffect(() => {
    if (mine) document.getElementById('acquiredOn')?.focus()
  }, [mine, err.seq])
  return (
    <>
      <div>
        <label htmlFor="acquiredOn">{ko.assetNew.acquiredOn}</label>
        <DateInput
          id="acquiredOn" value={day} invalid={invalid} aria-describedby={invalid ? err.describedBy : undefined}
          onChange={(iso) => { setDay(iso); report(iso); if (mine) setFixedAt(err.seq) }}
        />
      </div>
      <div>
        <label htmlFor="purchasePrice">{ko.assetNew.purchasePrice}</label>
        <input
          id="purchasePrice" inputMode="numeric" autoComplete="off" value={price}
          onChange={(e) => setPrice(e.target.value.replace(/[^\d]/g, ''))}
        />
      </div>
      <input type="hidden" name="extra.cost" value={JSON.stringify({ purchasedAt: day, purchasePrice: price })} />
    </>
  )
}
