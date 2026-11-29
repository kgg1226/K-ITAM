'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { kstToday } from '@/core/domain/day'
import type { ContractRowDto } from '../dto'
import { ko } from '../locales/ko'
import { DateInput } from '@/core/ui/date-input'
import { contractListHref } from '@/core/ui/links'

/**
 * 해지·보관·삭제. 셋이 하는 일이 다르므로 한 버튼에 묶지 않는다 — 03-flows 12.
 * 해지는 비용을 0 으로 만들고, 보관은 치우기만 하고, 삭제는 결제가 없을 때만 된다.
 */
export function ContractActions({
  locale, contract, canDelete,
}: {
  locale: string
  contract: ContractRowDto
  /** 지우기는 `cost` 삭제 권한이 있을 때만 보인다(07-permissions — 해지 · 보관은 수정). */
  canDelete: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')
  const [asking, setAsking] = useState<'' | 'terminate' | 'delete'>('')
  const [on, setOn] = useState(kstToday())

  async function send(path: string, init: RequestInit) {
    setBusy(true)
    setError('')
    const res = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json' },
    })
    if (!res.ok) {
      setBusy(false)
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return null
    }
    return res
  }

  async function terminate() {
    const res = await send(`/api/cost/contracts/${contract.id}/state`, {
      method: 'POST',
      body: JSON.stringify({ version: contract.version, action: 'TERMINATE', on }),
    })
    if (!res) return
    const r = await res.json()
    setAsking('')
    // 몇 달이 0 이 되고 몇 달이 남았는지 함께 알린다 — 결제가 붙은 달은 남는다.
    setDone(
      r.keptPaid > 0
        ? ko.terminatedWithKept(r.zeroed, r.keptPaid)
        : ko.terminatedPlain(r.zeroed),
    )
    // 새 version 이 닿은 뒤에 버튼을 푼다. 먼저 풀면 이어 누른 보관이 낡은 값으로 나간다.
    await router.refresh()
    setBusy(false)
  }

  async function archive(next: boolean) {
    const res = await send(`/api/cost/contracts/${contract.id}/state`, {
      method: 'POST',
      body: JSON.stringify({ version: contract.version, action: 'ARCHIVE', archived: next }),
    })
    if (!res) return
    setDone('')
    await router.refresh()
    setBusy(false)
  }

  async function remove() {
    const res = await send(`/api/cost/contracts/${contract.id}`, { method: 'DELETE' })
    if (res) router.push(contractListHref(locale))
    setBusy(false)
  }

  return (
    <div className="contract__actions">
      <div className="contract__actions-row">
        {!contract.terminatedAt && (
          <button type="button" className="btn" disabled={busy} onClick={() => setAsking('terminate')}>
            {ko.terminate}
          </button>
        )}
        <button
          type="button"
          className="btn"
          disabled={busy}
          onClick={() => archive(!contract.archivedAt)}
        >
          {contract.archivedAt ? ko.unarchive : ko.archive}
        </button>
        {canDelete && contract.paymentCount === 0 && (
          <button type="button" className="btn btn--danger" disabled={busy} onClick={() => setAsking('delete')}>
            {ko.remove}
          </button>
        )}
      </div>

      {asking === 'terminate' && (
        <div className="contract__confirm">
          <label htmlFor="termOn">{ko.terminateOn}</label>
          <DateInput id="termOn" value={on} onChange={setOn} />
          <p>{ko.terminateHelp}</p>
          <div className="contract__actions-row">
            <button type="button" className="btn btn--primary" disabled={busy} onClick={terminate}>
              {ko.terminate}
            </button>
            <button type="button" className="btn" onClick={() => setAsking('')}>
              {ko.cancel}
            </button>
          </div>
        </div>
      )}

      {asking === 'delete' && (
        <div className="contract__confirm">
          <p>{ko.deleteHelp}</p>
          <div className="contract__actions-row">
            <button type="button" className="btn btn--danger" disabled={busy} onClick={remove}>
              {ko.remove}
            </button>
            <button type="button" className="btn" onClick={() => setAsking('')}>
              {ko.cancel}
            </button>
          </div>
        </div>
      )}

      {done && <p className="field-done">{done}</p>}
      {error && <p className="field-error">{error}</p>}
    </div>
  )
}
