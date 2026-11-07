'use client'

import { useState } from 'react'
import { ko } from '../locales/ko'

export function ReportForm({ assetId, back }: { assetId: string; back: string }) {
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const res = await fetch('/api/loss/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId, reason }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    // 자산 화면으로 돌아가면 사고 상태 꼬리표가 "분실 의심" 으로 바뀌어 있다
    window.location.assign(back)
  }

  return (
    <form className="incidents__report" onSubmit={submit}>
      <label>
        <span>{ko.reportReason}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required />
      </label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="incidents__report-actions">
        <a className="btn" href={back}>{ko.reportCancel}</a>
        <button type="submit" className="btn btn--danger" disabled={busy || reason.trim() === ''}>{ko.reportSubmit}</button>
      </div>
    </form>
  )
}
