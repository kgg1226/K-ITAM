import type { ReactNode } from 'react'
import { showDate } from '@/core/ui/date'
import { common } from '@/core/locales/ko'
import { DaysLeftBare } from '@/core/ui/days-left'
import { dayClass, daysUntil } from '../rules'

/**
 * 자산 상세 "끝나는 날" 한 줄(screens.md "끝나는 날", 03-decisions 13-97 · 리뷰 R-52) — 이름(`dt`) · 날짜와 남은 날(`dd`) · 한 줄 설명(`dd`).
 *
 * - 설명은 **보이는 글자**로 날짜 다음에 둔다 — 화면 읽기 프로그램이 이름 → 날짜 → 설명 순서로 읽는다. 날짜 칸에는 `aria-describedby` 로
 *   설명을 잇는다(Modern Web Guidance "accessibility" — 보이는 설명은 그 요소에 프로그램으로 잇는다).
 * - `dl` 의 `div` 묶음 안에 들어간다. 묶음 `div` 는 부르는 쪽이 둔다 — lifecycle 의 두 줄은 직접, 보안 지원 종료 줄은 core 의 조각 상자가
 *   (`asset.endDates`, 04-architecture). `eol`(층 2)이 같은 모양을 쓰도록 `ui.ts` 로 연다.
 * - `id` 는 한 화면 안에서 겹치지 않게 부르는 쪽이 준다.
 */
export function EndDateRow({ id, label, help, children }: { id: string; label: string; help: string; children: ReactNode }) {
  const helpId = `${id}-help`
  return (
    <>
      <dt>{label}</dt>
      <dd className="end-dates__day" aria-describedby={helpId}>{children}</dd>
      <dd className="end-dates__help" id={helpId}>{help}</dd>
    </>
  )
}

/**
 * 날짜와 남은 날 — 날짜 아래 작게 "31일 전" · "오늘" · "3일 지남"(design-system "D-day"). 줄 이름이 무엇이 끝나는지 말하므로
 * 사건의 말은 보이는 글에서 뺀다 — 화면 읽기 프로그램은 "만료 31일 전" 을 읽는다(03-decisions 13-224).
 * 1년 넘게 지난 날은 날수 대신 `longPast` 를 적는다. 날짜가 없으면 "—" 와, 있으면 그 까닭(`none`)을 함께 둔다.
 */
export function EndDay({ day, longPast, none }: { day: string | null; longPast: string; none?: string }) {
  if (!day) {
    return <><span className="mono">—</span>{none && <small className="end-dates__none">{none}</small>}</>
  }
  const d = daysUntil(day)
  return (
    <>
      <span className="mono">{showDate(day)}</span>
      <small className={`dday ${dayClass(d)}`}><DaysLeftBare event={common.dayEvent.expire} days={d} longPast={longPast} /></small>
    </>
  )
}
