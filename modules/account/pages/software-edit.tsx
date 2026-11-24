'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SoftwareDto } from '../dto'
import { ko } from '../locales/ko'
import { SoftwareForm } from './software-form'

/** 상세 머리의 수정·삭제. 지우는 것은 계정과 계약이 없을 때만 된다. */
/** 고치기는 `software` 수정, 지우기는 `software` 삭제다(05-questions U3-9) — 지울 수 없으면 단추를 그리지 않는다. */
export function SoftwareEdit({ software, canDelete }: { software: SoftwareDto; canDelete: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [asking, setAsking] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setBusy(true)
    setError('')
    const res = await fetch(`/api/account/software/${software.id}`, { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setAsking(false)
      return
    }
    router.push('../')
    router.refresh()
  }

  return (
    <div className="contract__actions">
      <div className="contract__actions-row">
        <button type="button" className="btn" onClick={() => setOpen(!open)}>
          {open ? ko.cancel : ko.edit}
        </button>
        {canDelete && (
          <button type="button" className="btn btn--danger" onClick={() => setAsking(true)}>
            {ko.remove}
          </button>
        )}
      </div>

      {open && (
        <div className="software-edit__form">
          <SoftwareForm software={software} onDone={() => setOpen(false)} />
        </div>
      )}

      {asking && (
        <div className="contract__confirm">
          <p>{ko.deleteSoftwareHelp}</p>
          <div className="contract__actions-row">
            <button type="button" className="btn btn--danger" disabled={busy} onClick={remove}>
              {ko.remove}
            </button>
            <button type="button" className="btn" onClick={() => setAsking(false)}>
              {ko.cancel}
            </button>
          </div>
        </div>
      )}

      {error && <p className="field-error">{error}</p>}
    </div>
  )
}
