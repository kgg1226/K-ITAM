'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { ATTACHMENT_ACCEPT, ATTACHMENT_REJECTED } from '@/core/domain/attachment-kind'
import { ko } from '../locales/ko'

/** 실패한 응답의 말 — 올리기 · 지우기가 같이 쓴다 */
export async function attachmentMessage(res: Response): Promise<string> {
  // 413 은 어디서 막혔든(nginx · api) 같은 말로 — nginx 의 413 본문은 JSON 이 아니다(03-flows 16 · 13-176 ①)
  if (res.status === 413) return ko.attachTooBig
  const j = await res.json().catch(() => ({ message: ko.attachFailed }))
  return (j.message as string | undefined) ?? ko.attachFailed
}

export function AttachmentUpload({ target }: { target: { assetId?: string; contractId?: string } }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const errorId = useId()
  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const form = e.currentTarget
    const data = new FormData(form)
    if (target.assetId) data.set('assetId', target.assetId)
    if (target.contractId) data.set('contractId', target.contractId)
    setBusy(true); setError('')
    const res = await fetch('/api/attachments', { method: 'POST', body: data })
    if (!res.ok) { setError(await attachmentMessage(res)); setBusy(false); return }
    form.reset()
    router.refresh()
    setBusy(false)
  }
  return (
    <form className="attachments__form" onSubmit={submit}>
      <label><span className="sr-only">{ko.attachFile}</span><input
        type="file" name="file" accept={ATTACHMENT_ACCEPT} required
        aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
        onChange={() => setError('')}
      /></label>
      <button type="submit" className="btn btn--sm" title={ko.attachTypes} disabled={busy}>{ko.attachUpload}</button>
      {/* 형식 거절이면 받는 형식을 title 로만(13-310 ②) — 사유는 나누지 않는다 */}
      {error && <p id={errorId} className="field-error" role="alert" title={error.startsWith(ATTACHMENT_REJECTED) ? ko.attachTypes : undefined}>{error}</p>}
    </form>
  )
}

export function AttachmentDelete({ id, name }: { id: string; name: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function remove() {
    if (!window.confirm(ko.attachDeleteConfirm(name))) return
    setBusy(true); setError('')
    const res = await fetch(`/api/attachments/${id}`, { method: 'DELETE' })
    if (!res.ok) { setError(await attachmentMessage(res)); setBusy(false); return }
    router.refresh()
    setBusy(false)
  }
  return (
    <>
      <button type="button" className="btn btn--sm" disabled={busy} onClick={remove}>{ko.attachDelete}</button>
      {error && <span className="field-error">{error}</span>}
    </>
  )
}
