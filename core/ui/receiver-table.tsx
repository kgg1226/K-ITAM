'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ReceiverRowDto } from '@/core/app/notify/inbox'
import { common, inboxText as t } from '@/core/locales/ko'

/**
 * 받는 계정 정하기(screens.md "알림함", 03-decisions E-6). 시스템 운영자에게만 내려온다.
 * 줄마다 저장한다 — 한 종류가 한 번의 저장이고 변경 이력 한 줄이다(03-flows 17).
 */
export function ReceiverTable({ rows }: { rows: ReceiverRowDto[] }) {
  return (
    <section className="costs__block receivers">
      <h2>{t.receiversTitle}</h2>
      <p className="form-help">{t.receiversHelp}</p>
      <div className="table-scroll">
        <table className="receivers__table">
          <thead>
            <tr>
              <th>{t.colKind}</th>
              <th>{t.colRoles}</th>
              <th>{t.colReceivers}</th>
              <th>
                <span className="sr-only">{t.save}</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <ReceiverRow key={r.kind} row={r} />
            ))}
          </tbody>
        </table>
      </div>
    </section>
  )
}

function ReceiverRow({ row }: { row: ReceiverRowDto }) {
  const router = useRouter()
  const [picked, setPicked] = useState<string[]>(row.receiverIds)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const kindLabel = common.notifyKind[row.kind]
  const changed = [...picked].sort().join() !== [...row.receiverIds].sort().join()

  function toggle(id: string) {
    setDone('')
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function save() {
    setBusy(true)
    setError('')
    setDone('')
    const res = await fetch('/api/notifications/receivers', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: row.kind, userIds: picked }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: t.failed }))
      setError(j.message ?? t.failed)
      return
    }
    setDone(t.saved)
    router.refresh()
  }

  return (
    <tr>
      <th scope="row">
        {kindLabel}
        {row.slack && <span className="tag">{t.slack}</span>}
      </th>
      <td>{row.roles.map((r) => t.role[r]).join(' · ')}</td>
      <td>
        {row.candidates.length === 0 ? (
          <span className="empty">{t.noCandidate}</span>
        ) : (
          <div className="receivers__people">
            {row.candidates.map((c) => (
              <label key={c.userId} className="inline-check">
                <input
                  type="checkbox"
                  aria-label={`${kindLabel} ${c.label}`}
                  checked={picked.includes(c.userId)}
                  onChange={() => toggle(c.userId)}
                />
                {c.label}
              </label>
            ))}
          </div>
        )}
        <p className="form-help">{row.receiverIds.length === 0 ? t.fallbackNow : t.fallback}</p>
        {done && <p className="field-done">{done}</p>}
        {error && <p className="field-error">{error}</p>}
      </td>
      <td className="num">
        <button type="button" className="btn" disabled={busy || !changed} onClick={save}>
          {t.save}
        </button>
      </td>
    </tr>
  )
}
