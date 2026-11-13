'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

type Action = 'ASSIGN' | 'RETURN' | 'WIPE_DONE' | 'REPAIR_IN' | 'REPAIR_OUT' | 'DISPOSE'
type Person = { id: string; name: string; orgName: string | null }

/** 전이표에서 허용된 동작만 버튼으로 받는다. 화면이 규칙을 다시 판단하지 않는다. */
export function AssetActions({
  assetId, allowed, people, hasHolder,
}: { assetId: string; allowed: Action[]; people: Person[]; hasHolder: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [open, setOpen] = useState<Action | null>(null)
  const [holderId, setHolderId] = useState('')
  // 사용자가 없는 수리 건은 사용 중으로 돌릴 수 없다 — 회수 절차만 남는다.
  const [repairTo, setRepairTo] = useState<'IN_USE' | 'WIPE_REQUIRED'>(
    hasHolder ? 'IN_USE' : 'WIPE_REQUIRED',
  )

  async function run(body: Record<string, unknown>) {
    setBusy(true); setError('')
    const res = await fetch(`/api/lifecycle/assets/${assetId}/action`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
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
            {people.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}{p.orgName ? ` · ${p.orgName}` : ''}
              </option>
            ))}
          </select>
          <button type="button" className="btn btn--primary" disabled={busy || !holderId}
            onClick={() => run({ action: 'ASSIGN', holderId })}>{ko.action.ASSIGN}</button>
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
        <div className="actions__panel">
          <p>{ko.disposeNote}</p>
          <button type="button" className="btn btn--danger" disabled={busy}
            onClick={() => run({ action: 'DISPOSE' })}>{ko.action.DISPOSE}</button>
          <button type="button" className="btn" disabled={busy}
            onClick={() => setOpen(null)}>{ko.cancel}</button>
        </div>
      )}

      {error && <p className="actions__error" role="alert">{error}</p>}
    </div>
  )
}
