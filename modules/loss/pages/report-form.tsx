'use client'

import { useState } from 'react'
import { ko } from '../locales/ko'
import { INCIDENT_KINDS } from '../rules'

export function ReportForm({ assetId, back }: { assetId: string; back: string }) {
  const [reason, setReason] = useState('')
  const [kind, setKind] = useState<string>('LOSS')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const res = await fetch('/api/loss/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId, kind, reason }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    // 자산 화면으로 돌아가면 머리 사고 태그가 바뀌어 있다(분실 "분실 의심", 다른 종류 "사고 · 종류")
    window.location.assign(back)
  }

  return (
    <form className="incidents__report" onSubmit={submit}>
      {/* 종류(03-flows 8, 13-286 ①) — 기본 분실 */}
      <label>
        <span>{ko.reportKind}</span>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {INCIDENT_KINDS.map((k) => <option key={k} value={k}>{ko.incidentKind[k]}</option>)}
        </select>
      </label>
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
