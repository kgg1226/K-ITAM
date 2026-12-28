import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { managerText } from '@/core/locales/ko'
import { sharedAccountsHref, softwareHref } from '@/core/ui/links'
import { PICK_MANAGER } from '@/modules/directory/reads'
import { getLeaveAccounts } from '../service'
import { ko } from '../locales/ko'
import { HandoverButton } from './handover-button'

/**
 * 퇴사 정리 상자의 "맡은 것 n" 과 상자 아래 한 줄(조각 `person.leave`, screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68).
 * **"해제할 계정 n" 은 `cost`(층 2)의 조각이 이 조각 바로 앞(order 15)에 그린다** — 줄마다 그 플랜의 월 비용을 붙이려면 금액을 가진 위 층이 그려야
 * 한다(03-decisions 13-179 · 리뷰 R-94, 절대 규칙 3). 판정 · 해제 단추는 이 모듈의 것(`reads.getLeaveAccounts` · `ui.ReleaseButton`)이다.
 * 맡은 것 — 관리 책임자인 소프트웨어 · 책임자인 공용 계정마다 "인수자 지정"
 * (관리 책임자 · 공용계정 책임자 지정 api 그대로 — 이관 대기에 넣는다). 그 일의 권한이 없으면 단추 없이 줄만. 둘 다 비면 아무것도 그리지
 * 않는다. 남은 것이 퇴사 뒤 가는 곳 — 계정 · 공용계정은 계정 관리 "확인 필요", 소프트웨어는 소프트웨어 목록 "관리 책임자 재지정 필요"
 * (03-decisions 13-167) — 을 한 줄로 상자 아래에 둔다(계정 · 맡은 것은 퇴사를 막지 않는다).
 */
export default async function LeaveAccounts({ ctx, locale, subjectId }: PanelProps) {
  if (!subjectId) return null
  const d = await getLeaveAccounts(ctx, subjectId)
  if (d === null) return null
  return (
    <>
      {d.handovers.length > 0 && (
        <section className="offboard__group" aria-labelledby="offboard-handovers-title">
          <h3 id="offboard-handovers-title">{ko.leaveHandoversTitle} <span className="offboard__count">{d.handovers.length}</span></h3>
          <ul className="offboard__rows">
            {d.handovers.map((h) => {
              const nameId = `offboard-handover-${h.id}`
              return (
                <li key={`${h.kind}-${h.id}`} className="offboard__row">
                  <span className="offboard__main">
                    <Link id={nameId} href={h.kind === 'software' ? softwareHref(locale, h.id) : sharedAccountsHref(locale)}>{h.label}</Link>
                    <span className="offboard__name">{h.kind === 'software' ? ko.leaveAsManager : ko.leaveAsResponsible}</span>
                  </span>
                  {h.pendingName && <span className="tag tag--pending">{managerText.pending(h.pendingName)}</span>}
                  {d.handoverSkip && (
                    <HandoverButton
                      base={h.kind === 'software' ? `/api/account/software/${h.id}/manager` : `/api/account/accounts/${h.id}/responsible`}
                      pick={{ source: PICK_MANAGER, skip: d.handoverSkip }} labelledBy={nameId}
                    />
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      )}
      <p className="offboard__note">{ko.leaveNote}</p>
    </>
  )
}
