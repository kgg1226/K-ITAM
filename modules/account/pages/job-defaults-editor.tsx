'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { JobDefaultsDto } from '../dto'
import { ko } from '../locales/ko'

/**
 * 기본 라이선스 목록과 편집(`job_grade` 수정일 때만 단추가 보인다). 소프트웨어마다 하나, 플랜을 고르지 않으면 요청을 만들 때 첫 플랜을 쓴다
 * (02-data-model job_default_plan). 저장하면 통째로 바꾼다.
 */
export function JobDefaultsEditor({ dto }: { dto: JobDefaultsDto }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  /** 고른 소프트웨어 → 플랜(빈 값은 첫 플랜) */
  const [picked, setPicked] = useState<Record<string, string>>(
    Object.fromEntries(dto.lines.map((l) => [l.softwareId, l.planId ?? ''])),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  function toggle(id: string) {
    setPicked((prev) => {
      const next = { ...prev }
      if (id in next) delete next[id]
      else next[id] = ''
      return next
    })
  }

  async function save() {
    setBusy(true); setError(''); setNotice('')
    const res = await fetch(`/api/account/job-defaults/${dto.jobRoleId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: Object.entries(picked).map(([softwareId, planId]) => ({ softwareId, planId: planId || null })) }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    const j = (await res.json()) as { changed: boolean }
    setEditing(false)
    setNotice(j.changed ? ko.jobDefaultsSaved : ko.jobDefaultsSame)
    router.refresh()
  }

  if (!editing) {
    return (
      <>
        {dto.lines.length === 0 ? (
          <p className="job-defaults__empty">
            {ko.jobDefaultsEmpty}{' '}
            {dto.canEdit && <button type="button" className="btn" onClick={() => setEditing(true)}>{ko.jobDefaultsCreate}</button>}
          </p>
        ) : (
          <>
            <ul className="job-defaults__list">
              {dto.lines.map((l) => (
                <li key={l.softwareId}>
                  <span>{l.softwareName}</span>
                  {'planName' in l && <span className="job-defaults__plan">{l.planName ?? ko.jobDefaultsNoPlan}</span>}
                </li>
              ))}
            </ul>
            {dto.canEdit && <button type="button" className="btn" onClick={() => setEditing(true)}>{ko.jobDefaultsEdit}</button>}
          </>
        )}
        {notice && <p className="field-done" role="status">{notice}</p>}
      </>
    )
  }

  return (
    <div className="job-defaults__edit">
      {dto.choices.length === 0 ? (
        <p className="job-defaults__empty">{ko.swEmpty}</p>
      ) : (
        <ul className="job-defaults__list">
          {dto.choices.map((s) => (
            <li key={s.id}>
              <label className="inline-check">
                <input type="checkbox" checked={s.id in picked} disabled={busy} onChange={() => toggle(s.id)} />
                {s.name}
              </label>
              <select
                aria-label={`${s.name} ${ko.colPlan}`} disabled={busy || !(s.id in picked)}
                value={picked[s.id] ?? ''} onChange={(e) => setPicked((prev) => ({ ...prev, [s.id]: e.target.value }))}
              >
                <option value="">{ko.jobDefaultsNoPlan}</option>
                {s.plans.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </li>
          ))}
        </ul>
      )}
      <div className="inline-form">
        <button type="button" className="btn" disabled={busy} onClick={() => { setEditing(false); setError('') }}>{ko.cancel}</button>
        <button type="button" className="btn btn--primary" disabled={busy} onClick={save}>{ko.save}</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}
