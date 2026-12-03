'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { focusRegionTitle } from '@/core/ui/focus-region'
import { ko } from '../locales/ko'

/**
 * 계정 하나 해제(임직원 상세, 단계 U-8) — 계정 관리 표와 같은 요청(`DELETE /api/account/accounts/{id}`)이다. 퇴사 정리 상자(리뷰 R-68)처럼
 * 초점 구역(`data-focus-region`) 안이면 되고 나서 초점을 그 제목으로 옮긴다 — 해제한 줄과 단추가 다시 그려 사라진다
 */
export function ReleaseButton({ id, version, label }: { id: string; version: number; label: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function release(e: React.MouseEvent<HTMLButtonElement>) {
    const at = e.currentTarget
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
    focusRegionTitle(at)
    router.refresh()
  }

  return (
    <>
      <button type="button" className="btn btn--sm" aria-label={label} disabled={busy} onClick={release}>{ko.release}</button>
      {error && <span className="field-error" role="alert">{error}</span>}
    </>
  )
}
