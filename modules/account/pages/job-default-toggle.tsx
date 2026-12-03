'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { JobDefaultRequestsDto } from '../dto'
import { showDate } from '@/core/ui/date'
import { ko } from '../locales/ko'

/** 직무 기본 라이선스 자동 요청 켜기 · 끄기(05-questions U8-2 (나)). 켠 시각 이후에 직무가 정해진 사람만 대상이다 */
export function JobDefaultToggle({ state }: { state: JobDefaultRequestsDto }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function flip() {
    setBusy(true); setError('')
    const res = await fetch('/api/account/job-default-requests', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ on: !state.on }),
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
    <div className="inline-form job-default-toggle">
      <span className={state.on ? 'tag tag--ok' : 'tag'} role="status">
        {state.on && state.from ? ko.adminLicenseOn(showDate(state.from)) : ko.adminLicenseOff}
      </span>
      <button type="button" className={state.on ? 'btn' : 'btn btn--primary'} disabled={busy} onClick={flip}>
        {state.on ? ko.adminLicenseTurnOff : ko.adminLicenseTurnOn}
      </button>
      {error && <p className="field-error">{error}</p>}
    </div>
  )
}
