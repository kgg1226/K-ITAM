'use client'

import type { ReactNode } from 'react'
import { common } from '@/core/locales/ko'

/**
 * **일괄 처리 막대 하나**(03-decisions ⑩ S-5, step-U U-12c) — 표에서 행을 고르면 표 위에 뜨는 줄(시안 Ex02 "2개 선택 · 단추들").
 * 고른 것이 없으면 부르는 쪽이 그리지 않는다. 단추(`children`)는 화면이 넘기고, 이 조각은 건수 · 선택 해제만 맡는다.
 * 단추를 누른 뒤 건마다 보내고 건별 결과를 보이는 일은 화면의 몫이다(03-flows "여러 건을 한 번에" — 한 건이 트랜잭션 하나).
 */
export function BulkBar({ count, note, onClear, children }: {
  count: number
  /** 건수 뒤 덧붙임 — 예: 자산 목록의 "다른 쪽에서 고른 2대 포함"(03-decisions 13-13). 세는 말(대 · 개)이 화면마다 달라 화면이 넘긴다 */
  note?: string
  onClear: () => void
  children: ReactNode
}) {
  return (
    <div className="bulk-bar" role="region" aria-label={common.bulkLabel}>
      <p className="bulk-bar__count">
        <strong>{common.bulkPicked(count)}</strong>
        {note && <span className="bulk-bar__note"> · {note}</span>}
      </p>
      <div className="bulk-bar__actions">
        {children}
        <button type="button" className="btn" onClick={onClear}>{common.bulkClear}</button>
      </div>
    </div>
  )
}
