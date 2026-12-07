'use client'

import { useRef, useState } from 'react'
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

type NoResult = { kind: 'CHECKED' | 'ALREADY' | 'NOT_TARGET' | 'ERROR'; text: string }

/**
 * "자산번호" 칸(03-flows 9 "자산번호로 확인", 13-180). 치거나 붙여 넣거나 바코드 리더로 읽고 Enter 면 확인하고, 결과를 칸 아래 한 줄에
 * 적은 뒤 칸을 비우고 초점을 그대로 둔다 — 다음 자산을 바로 받는다.
 * Enter 는 폼의 기본 제출에 맡긴다 — 한글 입력기(IME)가 글자를 맺는 Enter 로는 브라우저가 제출하지 않는다(Modern Web Guidance
 * `ime-safe-enter-submit`). 바코드 리더는 키보드처럼 글자와 Enter 를 쳐 넣으므로 따로 붙일 것이 없다.
 */
export function AuditNoForm() {
  const router = useRouter()
  const input = useRef<HTMLInputElement>(null)
  const [value, setValue] = useState('')
  const [busy, setBusy] = useState(false)
  const [result, setResult] = useState<NoResult | null>(null)
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const assetNo = value.trim()
    if (!assetNo || busy) return
    setBusy(true)
    const res = await fetch('/api/audit/check-no', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ assetNo }) })
    const j = await res.json().catch(() => ({ message: ko.failed }))
    if (!res.ok) setResult({ kind: 'ERROR', text: j.message ?? ko.failed })
    else if (j.result === 'CHECKED') setResult({ kind: 'CHECKED', text: ko.auditNoChecked(j.assetNo, j.name, String(j.checkedAt).slice(11, 16)) })
    else if (j.result === 'ALREADY') setResult({ kind: 'ALREADY', text: ko.auditNoAlready(j.assetNo, j.name) })
    else setResult({ kind: 'NOT_TARGET', text: ko.auditNoNotTarget(assetNo) })
    setValue('')
    setBusy(false)
    input.current?.focus()
    if (res.ok && j.result === 'CHECKED') router.refresh()
  }
  return (
    <form className="audit__by-no" onSubmit={submit}>
      <label htmlFor="audit-asset-no">{ko.auditNoLabel}</label>
      <div className="audit__by-no-row">
        <input
          ref={input} id="audit-asset-no" className="mono" value={value} onChange={(e) => setValue(e.target.value)}
          inputMode="text" enterKeyHint="done" autoComplete="off" autoCapitalize="characters" autoCorrect="off" spellCheck={false}
          maxLength={100} aria-describedby="audit-asset-no-result"
        />
        <button type="submit" className="btn" disabled={busy || value.trim() === ''}>{ko.auditCheck}</button>
      </div>
      <p id="audit-asset-no-result" className={`audit__by-no-result audit__by-no-result--${result?.kind.toLowerCase() ?? 'none'}`} aria-live="polite">
        {result?.text ?? ko.auditNoHelp}
      </p>
    </form>
  )
}
