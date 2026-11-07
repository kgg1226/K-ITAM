'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

/** 해제와 영구 전환. 둘 다 수행자와 시각이 남는다(03-flows 3). 영구 차단도 해제할 수 있다. */
export function BlockActions({ id, version, permanent }: { id: string; version: number; permanent: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send(action: 'release' | 'escalate') {
    setBusy(true); setError('')
    const res = await fetch(`/api/ip-guard/blocks/${id}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action, version }),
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

  return (
    <span className="access-log__actions">
      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => send('release')}>{ko.blockRelease}</button>
      {!permanent && (
        <button type="button" className="btn btn--sm btn--danger" disabled={busy} onClick={() => send('escalate')}>
          {ko.blockEscalate}
        </button>
      )}
      {error && <span className="field-error">{error}</span>}
    </span>
  )
}
