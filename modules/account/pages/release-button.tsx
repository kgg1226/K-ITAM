'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

/** 계정 하나 해제(임직원 상세, 단계 U-8) — 계정 관리 표와 같은 요청(`DELETE /api/account/accounts/{id}`)이다 */
export function ReleaseButton({ id, version, label }: { id: string; version: number; label: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function release() {
    setBusy(true); setError('')
    const res = await fetch(`/api/account/accounts/${id}`, {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  return (
    <>
      <button type="button" className="btn btn--sm" aria-label={label} disabled={busy} onClick={release}>{ko.release}</button>
      {error && <span className="field-error" role="alert">{error}</span>}
    </>
  )
}
