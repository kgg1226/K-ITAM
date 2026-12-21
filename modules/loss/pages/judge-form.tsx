'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

/** 판정. 사유를 받는다 — 무엇을 확인했는지가 기록이다(03-flows 8). */
/** mode — 분실 판정(judge) · 분실 외 종류 판정(judge-other: "조치 완료" · "종결 — 사고 아님") · 되찾음(recover). 버튼 꼴과 순서는 같다 */
export function JudgeForm({ assetId, version, mode }: { assetId: string; version: number; mode: 'judge' | 'judge-other' | 'recover' }) {
  const router = useRouter()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send(action: 'CONFIRM' | 'DISMISS') {
    setBusy(true); setError('')
    const res = await fetch('/api/loss/judge', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId, action, reason, version }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    await router.refresh()
    setBusy(false)
  }

  const empty = reason.trim() === ''
  return (
    <div className="incidents__judge">
      <label>
        <span className="sr-only">{ko.lossReason}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={ko.lossReason} maxLength={200} />
      </label>
      {mode !== 'recover' ? (
        <>
          <button type="button" className="btn btn--sm btn--danger" disabled={busy || empty} onClick={() => send('CONFIRM')}>{mode === 'judge' ? ko.lossConfirm : ko.incidentDone}</button>
          <button type="button" className="btn btn--sm" disabled={busy || empty} onClick={() => send('DISMISS')}>{mode === 'judge' ? ko.lossDismiss : ko.incidentDismiss}</button>
        </>
      ) : (
        <button type="button" className="btn btn--sm" disabled={busy || empty} onClick={() => send('DISMISS')}>{ko.lossRecover}</button>
      )}
      {error && <span className="field-error">{error}</span>}
    </div>
  )
}
