'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ManagerCandidateDto, SoftwareDto } from '../dto'
import { ko } from '../locales/ko'

async function send(url: string, method: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, {
    method, headers: { 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body),
  })
  if (res.ok) return null
  const j = (await res.json().catch(() => null)) as { message?: string } | null
  return j?.message ?? ko.failed
}

/**
 * 소프트웨어 머리의 "관리 책임자 {이름} ({조직}) · 변경"(screens.md "소프트웨어 상세", 03-decisions 8-3).
 * "변경" 은 최고 관리자에게만 — 사람과 사유를 받아 **이관 대기**에 넣는다. 받는 사람이 확인하기 전까지
 * "이관 대기 — {이름}" 을 함께 보이고, 최고 관리자는 그 지정을 거둘 수 있다.
 */
export function ManagerHead({ software, candidates }: { software: SoftwareDto; candidates: ManagerCandidateDto[] | null }) {
  const router = useRouter()
  const [open, setOpen] = useState<'assign' | 'cancel' | null>(null)
  const [personId, setPersonId] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const base = `/api/account/software/${software.id}/manager`
  // 정보 공개 범위(software.manager)가 숨김이면 칸이 없다 — 줄째 그리지 않는다
  if (software.manager === undefined && !software.can.assignManager) return null

  async function run(method: 'POST' | 'DELETE') {
    setBusy(true)
    setError('')
    const err = await send(base, method, method === 'POST' ? { personId, reason } : { reason })
    setBusy(false)
    if (err) { setError(err); return }
    setOpen(null); setPersonId(''); setReason('')
    router.refresh()
  }

  const m = software.manager
  return (
    <div className="mgr-head">
      <span className="mgr-head__label">{ko.managerLabel}</span>{' '}
      <b>{m ? m.name : ko.managerNone}</b>
      {m?.orgName && <span className="mgr-head__org"> ({m.orgName})</span>}
      {m?.left && <span className="tag tag--warn">{ko.managerLeft}</span>}
      {software.managerPending && <span className="tag tag--pending">{ko.managerPending(software.managerPending.name)}</span>}
      {software.can.assignManager && (
        <>
          {' '}
          <button type="button" className="btn-link" onClick={() => setOpen(open === 'assign' ? null : 'assign')}>{ko.managerChange}</button>
          {software.managerPending && (
            <>
              {' · '}
              <button type="button" className="btn-link" onClick={() => setOpen(open === 'cancel' ? null : 'cancel')}>{ko.managerCancel}</button>
            </>
          )}
        </>
      )}
      {open === 'assign' && candidates && (
        <div className="mgr-form">
          <label>
            <span>{ko.managerPick}</span>
            <select value={personId} onChange={(e) => setPersonId(e.target.value)} disabled={busy}>
              <option value="">{ko.managerPickNone}</option>
              {candidates.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{c.orgName ? ` (${c.orgName})` : ''}</option>
              ))}
            </select>
          </label>
          <label>
            <span>{ko.managerReason}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={ko.managerReasonPlaceholder} maxLength={200} disabled={busy} />
          </label>
          <p className="form-help">{ko.managerPickHelp}</p>
          <button type="button" className="btn btn--primary btn--sm" disabled={busy || !personId || !reason.trim()} onClick={() => run('POST')}>
            {ko.managerAssign}
          </button>
        </div>
      )}
      {open === 'cancel' && (
        <div className="mgr-form">
          <label>
            <span>{ko.managerCancelReason}</span>
            <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} disabled={busy} />
          </label>
          <button type="button" className="btn btn--sm" disabled={busy || !reason.trim()} onClick={() => run('DELETE')}>{ko.managerCancel}</button>
        </div>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}

/**
 * "관리 책임 이관 요청 — 거절 · 이관 확인" 상자. 대기 칸이 자기 사람일 때만 서버가 `can.acceptManager` 를 참으로 보낸다
 * (03-decisions 8-3). 확인하면 할당 · 해제와 요청 처리를 맡는다.
 */
export function ManagerTransferBox({ software }: { software: SoftwareDto }) {
  const router = useRouter()
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  if (!software.can.acceptManager) return null
  const base = `/api/account/software/${software.id}/manager`

  async function run(path: 'accept' | 'reject') {
    setBusy(true)
    setError('')
    const err = await send(`${base}/${path}`, 'POST', path === 'reject' ? { note: note.trim() || null } : {})
    setBusy(false)
    if (err) { setError(err); return }
    router.refresh()
  }

  return (
    <section className="mgr-transfer" aria-label={ko.transferTitle}>
      <b>{ko.transferTitle}</b>
      <p>{ko.transferBody}</p>
      <input
        value={note} onChange={(e) => setNote(e.target.value)} placeholder={ko.transferRejectNote}
        aria-label={ko.transferRejectNote} maxLength={200} disabled={busy}
      />
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => run('reject')}>{ko.transferReject}</button>
      <button type="button" className="btn btn--primary btn--sm" disabled={busy} onClick={() => run('accept')}>{ko.transferAccept}</button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </section>
  )
}
