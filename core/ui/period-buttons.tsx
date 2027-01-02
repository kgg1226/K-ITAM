'use client'

import { useRouter } from 'next/navigation'
import { leaveThen } from './leave-guard'

/** 버튼 하나 — 누르면 두 날짜 칸이 될 값과 선택 상태(서버가 한국 날짜로 정해 넘긴다 — 그리는 곳마다 날짜가 달라지지 않게) */
export type PeriodButton = { key: string; label: string; from: string; to: string; pressed: boolean }

/**
 * **기간 버튼 줄**(03-decisions 13-232, R-139) — 변경 이력의 "이번 달 · 지난달 · 올해 · 전체 기간". 누르면 주소의 `from` · `to` 를
 * 그 값으로 바꾸고(빈 값은 뺀다 — 기간 없음 = 모두) 다른 조건(대상 종류 · 대상 하나)은 그대로 든다. 펼친 상세(`detail`)는 버린다 —
 * 걸러진 목록에 그 줄이 없을 수 있다. 날짜 칸은 주소의 날짜를 `key` 로 다시 그려지므로 버튼 값으로 채워진다.
 *
 * 선택 상태는 `aria-pressed`(Modern Web Guidance accessibility — "Manage toggle states"). 상태는 이름에 넣지 않는다.
 * 날짜 칸을 직접 고치면 주소가 바뀌고 서버가 다시 견주므로 어느 버튼과도 같지 않으면 선택이 풀린다.
 */
export function PeriodButtons({ path, label, items }: { path: string; label: string; items: readonly PeriodButton[] }) {
  const router = useRouter()
  const go = (b: PeriodButton) => {
    const q = new URLSearchParams(window.location.search)
    q.delete('detail')
    if (b.from) q.set('from', b.from); else q.delete('from')
    if (b.to) q.set('to', b.to); else q.delete('to')
    const s = q.toString()
    leaveThen(() => router.push(s ? `${path}?${s}` : path))
  }
  return (
    <div className="period-buttons" role="group" aria-label={label}>
      {items.map((b) => (
        <button key={b.key} type="button" className="btn btn--sm" aria-pressed={b.pressed} onClick={() => go(b)}>
          {b.label}
        </button>
      ))}
    </div>
  )
}
