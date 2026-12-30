'use client'

import { useState } from 'react'
import { PersonPick, type PickPerson } from '@/core/ui/person-pick'
import { ko } from '../locales/ko'
import { INCIDENT_KINDS } from '../rules'

/** 훈련 신고의 자산 후보(03-flows 8 ② — 13-362 부품, 후보는 볼 수 있는 폐기 전 자산) */
const DRILL_ASSETS = '/api/loss/drills/assets?pick=1'

/**
 * 신고 폼. `drill` — `none` 실제 신고만, `optional` 자산에서 연 화면의 첫 칸 "훈련" 체크(기본 꺼짐), `fixed` 보안 사고 "훈련 신고"(켜진 채 고정 · 자산 검색형 칸,
 * 03-flows 8 "훈련 신고의 자리와 규칙" · 리뷰 R-289). 훈련 신고는 `done` 으로 간다
 */
export function ReportForm({ assetId, back, drill = 'none', done }: {
  assetId?: string; back: string; drill?: 'none' | 'optional' | 'fixed'; done?: string
}) {
  const [reason, setReason] = useState('')
  const [kind, setKind] = useState<string>('LOSS')
  const [isDrill, setIsDrill] = useState(drill === 'fixed')
  const [pick, setPick] = useState<PickPerson | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const target = drill === 'fixed' ? (pick?.id ?? null) : assetId
    const res = await fetch(isDrill ? '/api/loss/drills' : '/api/loss/report', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId: target, kind, reason }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    // 자산 화면으로 돌아가면 머리 사고 태그가 바뀌어 있다(분실 "분실 의심", 다른 종류 "사고 · 종류"). 훈련은 자산 상태가 그대로라 보안 사고 탭으로
    window.location.assign(isDrill && done ? done : back)
  }

  return (
    <form className="incidents__report" onSubmit={submit}>
      {/* 훈련(13-343) — 종류 위 첫 칸. 자산 없이 시작한 신고는 켜진 채 고정 */}
      {drill !== 'none' && (
        <label className="incidents__drill" title={drill === 'fixed' ? ko.drill.fixedTitle : ko.drill.checkTitle}>
          <input type="checkbox" checked={isDrill} disabled={drill === 'fixed'} onChange={(e) => setIsDrill(e.target.checked)} />
          <span>{ko.drill.check}</span>
        </label>
      )}
      {/* 종류(03-flows 8, 13-286 ①) — 기본 분실 */}
      <label>
        <span>{ko.reportKind}</span>
        <select value={kind} onChange={(e) => setKind(e.target.value)}>
          {INCIDENT_KINDS.map((k) => <option key={k} value={k}>{ko.incidentKind[k]}</option>)}
        </select>
      </label>
      {drill === 'fixed' && (
        <div className="incidents__report-asset">
          <label htmlFor="drill-asset">{ko.drill.asset}</label>
          <PersonPick id="drill-asset" source={DRILL_ASSETS} value={null} onChange={setPick} label={ko.drill.asset} emptyLabel={ko.drill.assetEmpty} />
        </div>
      )}
      <label>
        <span>{ko.reportReason}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required />
      </label>
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="incidents__report-actions">
        <a className="btn" href={back}>{ko.reportCancel}</a>
        <button type="submit" className="btn btn--danger" disabled={busy || reason.trim() === ''}>{ko.reportSubmit}</button>
      </div>
    </form>
  )
}
