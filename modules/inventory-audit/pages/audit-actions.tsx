'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

async function send(url: string, method: string, body: unknown): Promise<string | null> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return null
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return j.message ?? ko.failed
}

export function OpenRoundForm({ defaultName }: { defaultName: string }) {
  const router = useRouter()
  const [name, setName] = useState(defaultName)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const err = await send('/api/audit/rounds', 'POST', { name })
    if (err) setError(err)
    else await router.refresh()
    setBusy(false)
  }
  return (
    <form className="audit__open" onSubmit={submit}>
      <label><span>{ko.auditName}</span><input value={name} onChange={(e) => setName(e.target.value)} maxLength={60} required /></label>
      <button type="submit" className="btn btn--primary" disabled={busy || name.trim() === ''}>{ko.auditOpen}</button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </form>
  )
}

export function AuditControls({ roundId, version, pending }: { roundId: string; version: number; pending: number }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function close() {
    // 미확인이 생기는 마감은 한 번 더 묻는다 — 1개월 뒤 조사 대상이 된다
    if (pending > 0 && !window.confirm(ko.auditCloseConfirm(pending))) return
    setBusy(true); setError('')
    const err = await send('/api/audit/rounds', 'PATCH', { roundId, version })
    if (err) setError(err)
    else await router.refresh()
    setBusy(false)
  }
  return (
    <span className="audit__controls">
      <button type="button" className="btn" disabled={busy} onClick={close}>{ko.auditClose}</button>
      {error && <span className="field-error">{error}</span>}
    </span>
  )
}

export function CheckButton({ itemId }: { itemId: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function check() {
    setBusy(true); setError('')
    const err = await send('/api/audit/check', 'POST', { itemId })
    if (err) setError(err)
    else await router.refresh()
    setBusy(false)
  }
  return (
    <span className="audit__check">
      <button type="button" className="btn btn--sm" disabled={busy} onClick={check}>{ko.auditCheck}</button>
      {error && <span className="field-error">{error}</span>}
    </span>
  )
}
