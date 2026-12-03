import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { managerText } from '@/core/locales/ko'
import { sharedAccountsHref, softwareHref } from '@/core/ui/links'
import { getLeaveAccounts } from '../service'
import { ko } from '../locales/ko'
import { HandoverButton } from './handover-button'
import { ReleaseButton } from './release-button'

/**
 * 퇴사 정리 상자의 "해제할 계정 n" · "맡은 것 n"(조각 `person.leave`, screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68).
 * 해제할 계정 — 소프트웨어 · 플랜 · "해제"(계정 관리와 같은 api). 맡은 것 — 관리 책임자인 소프트웨어 · 책임자인 공용 계정마다 "인수자 지정"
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
      {d.accounts.length > 0 && (
        <section className="offboard__group" aria-labelledby="offboard-accounts-title">
          <h3 id="offboard-accounts-title">{ko.leaveAccountsTitle} <span className="offboard__count">{d.accounts.length}</span></h3>
          <ul className="offboard__rows">
            {d.accounts.map((a) => (
              <li key={a.id} className="offboard__row">
                <span className="offboard__main">
                  <Link href={softwareHref(locale, a.softwareId)}>{a.softwareName}</Link>
                  {a.planName && <span className="offboard__name">{a.planName}</span>}
                </span>
                {a.suspended && <span className="tag">{ko.accountStatus.SUSPENDED}</span>}
                {a.canRelease && <ReleaseButton id={a.id} version={a.version} label={`${a.softwareName} ${ko.release}`} />}
              </li>
            ))}
          </ul>
        </section>
      )}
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
                  {d.candidates && (
                    <HandoverButton
                      base={h.kind === 'software' ? `/api/account/software/${h.id}/manager` : `/api/account/accounts/${h.id}/responsible`}
                      candidates={d.candidates} labelledBy={nameId}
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
