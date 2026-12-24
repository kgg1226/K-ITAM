'use client'

import { useState } from 'react'
import { personOptionLabel } from '@/core/domain/person-sub'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'
import { DISPOSE_REASON_MAX, disposeMismatch } from '../rules'
import { sendAction, type ActionBody } from './action-send'
import { EMPTY_LOAN, LoanFields, type LoanValue } from './loan-parts'
import { loanProblem } from '../rules'

type Action = 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE'
type Person = { id: string; name: string; orgName: string | null; title: string | null; noPledge?: boolean }

/** 전이표에서 허용된 동작만 버튼으로 받는다. 화면이 규칙을 다시 판단하지 않는다. */
/** 배정 창 사용자 칸의 맨 위 값 "공용"(03-flows 6 "공용 배정" · R-273) — 사람 id 와 겹치지 않는 값 */
const SHARED = 'shared'

export function AssetActions({
  assetId, assetNo, serial, allowed, people, hasHolder, orgs = [], removable = false, today = '',
}: {
  assetId: string
  /** 폐기 확인에서 다시 적을 값(R-35). 시리얼이 없으면(또는 이 사람에게 숨김이면) 자산번호만 묻는다 */
  assetNo: string
  serial: string | null
  allowed: Action[]; people: Person[]; hasHolder: boolean
  /** 공용 배정의 사용 조직("본사 > 재무팀"). 비면 "공용" 값이 없다(보조저장매체 · 조직 없음) */
  orgs?: { id: string; path: string }[]
  /** 보조저장매체 표시 분류 — 배정 칸 아래 승인자 · 사유 · 반납 예정일(03-flows 28, 리뷰 R-193) */
  removable?: boolean
  /** 한국 날짜 — 반납 예정일은 이보다 뒤 */
  today?: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Action | null>(null)
  const [holderId, setHolderId] = useState('')
  const [sharedOrgId, setSharedOrgId] = useState('')
  const shared = holderId === SHARED
  const [loan, setLoan] = useState<LoanValue>(EMPTY_LOAN)
  const loanBad = removable && loanProblem(loan, today) !== null
  // 폐기 확인 — 사람이 다시 적는 값과 사유(03-decisions 13-10 · R-35)
  const [typedNo, setTypedNo] = useState('')
  const [typedSerial, setTypedSerial] = useState('')
  const [reason, setReason] = useState('')
  const disposeBad = disposeMismatch({ assetNo, serial }, { assetNo: typedNo, serial: typedSerial, reason })
  // 사용자가 없는 수리 건은 사용 중으로 돌릴 수 없다 — 회수 절차만 남는다.
  const [repairTo, setRepairTo] = useState<'IN_USE' | 'WIPE_REQUIRED'>(
    hasHolder ? 'IN_USE' : 'WIPE_REQUIRED',
  )

  async function run(body: ActionBody) {
    setBusy(true); setError('')
    const r = await sendAction(assetId, body)
    setBusy(false)
    if (!r.ok) {
      setError(r.message)
      return
    }
    setOpen(null)
    router.refresh()
  }

  return (
    <div className="actions">
      <div className="actions__row">
        {allowed.map((a) => (
          <button
            key={a} type="button" disabled={busy}
            className={a === 'DISPOSE' ? 'btn btn--danger' : 'btn'}
            onClick={() => {
              setError('')
              if (a === 'ASSIGN' || a === 'REPAIR_OUT' || a === 'DISPOSE' || a === 'WIPE_DONE') {
                setOpen(a)
              } else {
                run({ action: a })
              }
            }}
          >
            {ko.action[a]}
          </button>
        ))}
      </div>

      {open === 'ASSIGN' && (
        <div className="actions__panel">
          <label htmlFor="holder">{ko.pickHolder}</label>
          <select id="holder" value={holderId} onChange={(e) => setHolderId(e.target.value)}>
            <option value="">—</option>
            {orgs.length > 0 && !removable && <option value={SHARED}>{ko.sharedHolder}</option>}
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {/* "이름 (조직 · 직책)"(03-decisions 13-99 · 리뷰 R-54) */}
                {personOptionLabel(p)}
              </option>
            ))}
          </select>
          {people.find((p) => p.id === holderId)?.noPledge && <p className="assign-pledge" role="status">{ko.holderNoPledge}</p>}
          {shared && (
            <>
              <label htmlFor="shared-org">{ko.sharedOrg}</label>
              <select id="shared-org" required value={sharedOrgId} onChange={(e) => setSharedOrgId(e.target.value)}>
                <option value="">—</option>
                {orgs.map((o) => <option key={o.id} value={o.id}>{o.path}</option>)}
              </select>
            </>
          )}
          {removable && <LoanFields people={people} value={loan} onChange={setLoan} today={today} />}
          <button type="button" className="btn btn--primary" disabled={busy || !holderId || (shared && !sharedOrgId) || loanBad}
            onClick={() => run(shared ? { action: 'ASSIGN', sharedOrgId }
              : removable ? { action: 'ASSIGN', holderId, loan } : { action: 'ASSIGN', holderId })}>{ko.action.ASSIGN}</button>
          <button type="button" className="btn" disabled={busy}
            onClick={() => setOpen(null)}>{ko.cancel}</button>
        </div>
      )}

      {open === 'REPAIR_OUT' && (
        <div className="actions__panel">
          <label htmlFor="repairTo">{ko.repairTo}</label>
          <select id="repairTo" value={repairTo}
            onChange={(e) => setRepairTo(e.target.value as 'IN_USE' | 'WIPE_REQUIRED')}>
            {hasHolder && <option value="IN_USE">{ko.opStatus.IN_USE}</option>}
            <option value="WIPE_REQUIRED">{ko.opStatus.WIPE_REQUIRED}</option>
          </select>
          <button type="button" className="btn btn--primary" disabled={busy}
            onClick={() => run({ action: 'REPAIR_OUT', repairTo })}>{ko.save}</button>
          <button type="button" className="btn" disabled={busy}
            onClick={() => setOpen(null)}>{ko.cancel}</button>
        </div>
      )}

      {open === 'WIPE_DONE' && (
        <div className="actions__panel">
          <p>{ko.wipeNote}</p>
          <button type="button" className="btn btn--primary" disabled={busy}
            onClick={() => run({ action: 'WIPE_DONE' })}>{ko.action.WIPE_DONE}</button>
          <button type="button" className="btn" disabled={busy}
            onClick={() => setOpen(null)}>{ko.cancel}</button>
        </div>
      )}

      {open === 'DISPOSE' && (
        <div className="actions__panel actions__panel--dispose" role="group" aria-label={ko.action.DISPOSE}>
          <p><strong>{ko.disposeNote}</strong> {ko.disposeConfirmHelp}</p>
          {/* 칸마다 이름표를 위에 둔다 — 이름표와 칸이 다른 줄로 갈리지 않게 */}
          <div className="actions__field">
            <label htmlFor="dispose-no">{ko.disposeConfirmNo}</label>
            <input id="dispose-no" className="mono" value={typedNo} autoComplete="off" placeholder={assetNo}
              onChange={(e) => setTypedNo(e.target.value)} />
          </div>
          {serial && (
            <div className="actions__field">
              <label htmlFor="dispose-serial">{ko.disposeConfirmSerial}</label>
              <input id="dispose-serial" className="mono" value={typedSerial} autoComplete="off"
                onChange={(e) => setTypedSerial(e.target.value)} />
            </div>
          )}
          <div className="actions__field actions__field--wide">
            <label htmlFor="dispose-reason">{ko.disposeReason}</label>
            <input id="dispose-reason" value={reason} maxLength={DISPOSE_REASON_MAX} placeholder={ko.disposeReasonHint}
              onChange={(e) => setReason(e.target.value)} />
          </div>
          <button type="button" className="btn btn--danger" disabled={busy || disposeBad !== null}
            onClick={() => run({ action: 'DISPOSE', confirmAssetNo: typedNo, confirmSerial: serial ? typedSerial : null, reason })}>
            {ko.action.DISPOSE}
          </button>
          <button type="button" className="btn" disabled={busy}
            onClick={() => setOpen(null)}>{ko.cancel}</button>
          {/* 무엇이 덜 맞는지 — 적기 시작한 뒤에만 보인다 */}
          {(typedNo || typedSerial || reason) && disposeBad && <p className="form-help">{disposeBad}</p>}
        </div>
      )}

      {error && <p className="actions__error" role="alert">{error}</p>}
    </div>
  )
}
