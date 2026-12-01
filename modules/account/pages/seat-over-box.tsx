'use client'

import { useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { amount } from '@/core/domain/money-view'
import { fromMinor, planCostAfter } from '@/core/domain/plan-cost'
import { common } from '@/core/locales/ko'
import { ko } from '../locales/ko'

/** 넘는 플랜 한 줄 — `seatOverAfter`(core/domain/seat.ts)가 낸 수와, 고칠 수 있는 사람에게만 주는 플랜 수정 칸 주소 */
export type SeatOverLine = {
  key: string
  /** 문장 머리에 적을 이름 — 플랜 이름, 여러 소프트웨어면 "소프트웨어 · 플랜" */
  name: string
  used: number
  total: number
  after: number
  over: number
  /** "좌석 상한 고치기" — `software` 수정 권한이 있을 때만(03-decisions 13-89) */
  fixHref?: string
  /** 단가 플랜이면 "그래도 할당하면 비용도 n석(월 x)으로 셉니다" 의 n · x(`seatOverCost`) — 단가가 없거나 숨김이면 없다 */
  cost?: { seats: number; monthly: string }
}

/** 고를 플랜의 단가 — `software.planPrice` 가 보일 때만 온다(PlanDto 와 같은 칸) */
export type PlanPriceOpt = { unitPrice?: string | null; unitPriceMonths?: number | null; currency?: string | null }

/**
 * 좌석을 `adding` 석 더 쓰면 그 플랜의 한 달 비용 — 경고 상자의 비용 문장(03-decisions 13-88, 리뷰 R-38). 셈은 대시보드와 같은
 * `planCostAfter`(core/domain/plan-cost.ts)다. **단가 없는 플랜은 없다** — 비용이 계약이라 그 문장이 사실이 아니다.
 * 단가가 숨김(`software.planPrice`)이어도 없다 — 금액을 짐작해 적지 않는다.
 */
export function seatOverCost(
  plan: PlanPriceOpt & { used: number; seatTotal: number | null }, adding: number,
): SeatOverLine['cost'] {
  if (plan.unitPrice == null || plan.unitPriceMonths == null) return undefined
  const c = planCostAfter({ seatCap: plan.seatTotal, seatsUsed: plan.used, unitPrice: plan.unitPrice, unitPriceMonths: plan.unitPriceMonths }, adding)
  return c ? { seats: c.seats, monthly: amount(fromMinor(c.minor), plan.currency ?? null) } : undefined
}

/**
 * 경고 상자를 띄웠는가 — **누른 그 고름에만 묶는다.** 고른 것(`key` — 사람 · 플랜 · 좌석 칸)이 바뀌면 숫자가 달라지므로 저절로 풀리고,
 * 같은 고름으로 되돌려도 다시 뜨지 않는다 — 단추를 다시 눌러야 묻는다. 풀기는 그리는 자리에서 한다(효과에서 지우면 한 번 더 그린다).
 */
export function useSeatAsk(key: string): [boolean, (on: boolean) => void] {
  const [state, setState] = useState({ key, on: false })
  if (state.key !== key) setState({ key, on: false })
  return [state.key === key && state.on, (on) => setState({ key, on })]
}

/**
 * **좌석 초과 경고 상자**(screens "할당 묶음 — 좌석 초과 경고 상자", 03-decisions 13-65 · 13-88 ~ 13-91, 리뷰 R-48, 기준 그림 U1).
 * 할당하면 상한을 넘게 될 때만, 보내기 전에 할당 칸 안에 뜬다. **막지 않는다** — 취소 · 좌석 상한 고치기 · 그래도 할당.
 * 할당 묶음 · 임직원 상세의 라이선스 부여 · 요청 상자가 이 조각 하나를 쓴다. 넘는지는 부르는 쪽이 판정해 줄로 넘긴다.
 *
 * - 넘는 플랜마다 한 줄. 하나면 "좌석 상한 고치기" 가 단추 줄에, 여럿이면 줄마다 붙는다(임직원 상세 — 13-89).
 * - 단가 플랜이면 도움말 뒤에 비용 문장(13-88, 리뷰 R-38) — 여럿이면 그 플랜의 줄 끝에 붙는다.
 * - `role="alert"` 로 알린다 — 누른 "계정 할당" 이 멈췄고 답을 기다린다(Modern Web Guidance "accessibility" 8 — 진행을 막는
 *   일은 assertive). 뜨면 초점을 **취소**로 옮긴다: 누르던 단추가 사라지므로 그대로 두면 초점이 문서 앞으로 가고,
 *   Enter 를 한 번 더 눌러도 넘겨 할당되지 않게 덜 위험한 쪽에 둔다. 닫힌 뒤 초점을 돌려주는 것은 부르는 쪽이 한다.
 * - 모달 창이 아니다 — 옆의 사람 목록 · 플랜을 고쳐 넘지 않게 만들 수 있어야 한다.
 */
export function SeatOverBox({ lines, busy = false, onCancel, onGo, goLabel = ko.seatOverGo }: {
  lines: SeatOverLine[]
  busy?: boolean
  onCancel: () => void
  onGo: () => void
  goLabel?: string
}) {
  const cancel = useRef<HTMLButtonElement>(null)
  useEffect(() => { cancel.current?.focus() }, [])
  const single = lines.length === 1 ? lines[0]! : null

  return (
    <div className="seat-over" role="alert">
      <p className="seat-over__title">{common.seatOverName}</p>
      {single ? (
        <p className="seat-over__line">{ko.seatOverLine(single.name, single)}</p>
      ) : (
        <ul className="seat-over__lines">
          {lines.map((l) => (
            <li key={l.key}>
              {ko.seatOverLine(l.name, l)}
              {l.cost && ` ${ko.seatOverCost(l.cost.seats, l.cost.monthly)}`}
              {l.fixHref && <> <Link href={l.fixHref}>{ko.seatOverFix}</Link></>}
            </li>
          ))}
        </ul>
      )}
      <p className="seat-over__help">{ko.seatOverHelp}</p>
      {single?.cost && <p className="seat-over__cost">{ko.seatOverCost(single.cost.seats, single.cost.monthly)}</p>}
      <div className="seat-over__actions">
        <button type="button" className="btn" ref={cancel} disabled={busy} onClick={onCancel}>{ko.cancel}</button>
        {single?.fixHref && <Link className="btn" href={single.fixHref}>{ko.seatOverFix}</Link>}
        <button type="button" className="btn btn--primary" disabled={busy} onClick={onGo}>{goLabel}</button>
      </div>
    </div>
  )
}
