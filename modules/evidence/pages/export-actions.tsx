'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { showDate } from '@/core/ui/date'
import { ko } from '../locales/ko'

/**
 * 아직 묶음이 없는 지난 달을 골라 만든다(03-flows 15 "수동 생성"). 단추는 "고른 달 묶음 생성"(리뷰 62).
 * 기본값은 **묶음이 없는 가장 최근 달** — 지난 달에 묶음이 없으면 지난 달이다. 이미 있는 달은 고르는 칸에 없다.
 */
export function ManualExport({ periods }: { periods: string[] }) {
  const router = useRouter()
  // periods 는 지난 달부터 거꾸로(rules.ts manualPeriods) — 첫 칸이 가장 최근
  const [period, setPeriod] = useState(periods[0] ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const res = await fetch('/api/exports', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ period }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.exportFailed }))
      setError(j.message ?? ko.exportFailed); setBusy(false); return
    }
    router.refresh()
    setBusy(false)
  }
  return (
    <form className="exports__form" onSubmit={submit}>
      <label>
        <span className="sr-only">{ko.exportColPeriod}</span>
        <select className="input" value={period} onChange={(e) => setPeriod(e.target.value)}>
          {periods.map((p) => <option key={p} value={p}>{showDate(p)}</option>)}
        </select>
      </label>
      <button type="submit" className="btn btn--primary" disabled={busy || !period}>{ko.monthlyMake}</button>
      {error && <p className="field-error" role="alert">{error}</p>}
    </form>
  )
}
