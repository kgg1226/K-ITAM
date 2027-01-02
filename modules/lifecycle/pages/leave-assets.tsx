import Link from 'next/link'
import type { PanelProps } from '@/core/slots'
import { assetHref } from '@/core/ui/links'
import { listLeaveAssets } from '../service'
import { ko } from '../locales/ko'
import { LeaveAssetButton } from './leave-asset-button'

/**
 * 퇴사 정리 상자의 "회수할 자산 n"(조각 `person.leave`, screens "임직원 상세", 03-decisions 13-161 · 리뷰 R-68). 퇴사를 막는 자산
 * (사용 중 · 수리 중, 13-155)마다 자산번호 · 이름 · 상태 · "회수 접수". 단추는 자산 상세와 같은 api(`POST …/action`)를 부르고, 회수할
 * 권한이 없으면 줄만 그린다. 회수할 것이 없으면 아무것도 그리지 않는다 — 모두 비면 화면이 "정리할 것이 없습니다." 한 줄을 둔다.
 */
export default async function LeaveAssets({ ctx, locale, subjectId }: PanelProps) {
  if (!subjectId) return null
  const rows = await listLeaveAssets(ctx, subjectId)
  if (rows === null || rows.length === 0) return null
  // 분실로 확정한 자산은 건수에서 뺀다 — 퇴사를 막지 않는다(13-461 · 리뷰 R-428)
  const count = rows.filter((r) => !r.lost).length
  return (
    <section className="offboard__group" aria-labelledby="offboard-assets-title">
      <h3 id="offboard-assets-title">{ko.leaveAssetsTitle} <span className="offboard__count">{count}</span></h3>
      <ul className="offboard__rows">
        {rows.map((r) => (
          <li key={r.id} className="offboard__row">
            <span className="offboard__main">
              <Link id={`offboard-asset-${r.id}`} className="offboard__mono" href={assetHref(locale, r.id)}>{r.assetNo}</Link>
              <span className="offboard__name">{r.name}</span>
            </span>
            {r.lost
              ? <span className="chip chip--lost">{ko.incidentStatus.LOST}</span>
              : <span className={`chip chip--${r.opStatus.toLowerCase()}`}>{ko.opStatus[r.opStatus]}</span>}
            {r.send && <LeaveAssetButton assetId={r.id} send={r.send} labelledBy={`offboard-asset-${r.id}`} />}
          </li>
        ))}
      </ul>
    </section>
  )
}
