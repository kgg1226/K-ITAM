'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { JobDefaultsDto } from '../dto'
import { ko } from '../locales/ko'
import { JobDefaultsChoiceList, pickedItems, type PickedDefaults } from './job-defaults-pick'

/**
 * 기본 라이선스 목록과 편집(`job_grade` 수정일 때만 단추가 보인다). 소프트웨어마다 하나, 플랜을 고르지 않으면 요청을 만들 때 첫 플랜을 쓴다
 * (02-data-model job_default_plan). 저장하면 통째로 바꾼다. 고를 거리 목록은 직무 추가 칸과 같은 조각(`JobDefaultsChoiceList`)이다.
 */
export function JobDefaultsEditor({ dto }: { dto: JobDefaultsDto }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  /** 고른 소프트웨어 → 플랜(빈 값은 첫 플랜) */
  const [picked, setPicked] = useState<PickedDefaults>(
    Object.fromEntries(dto.lines.map((l) => [l.softwareId, l.planId ?? ''])),
  )
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function save() {
    setBusy(true); setError(''); setNotice('')
    const res = await fetch(`/api/account/job-defaults/${dto.jobRoleId}`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ items: pickedItems(picked) }),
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
        // 직무 추가 칸과 같은 목록 — 등록된 소프트웨어 전부, 전사 공통은 꺼진 줄(03-decisions 13-92)
        <JobDefaultsChoiceList choices={dto.choices} picked={picked} onChange={setPicked} busy={busy} />
      )}
      <div className="inline-form">
        <button type="button" className="btn" disabled={busy} onClick={() => { setEditing(false); setError('') }}>{ko.cancel}</button>
        <button type="button" className="btn btn--primary" disabled={busy} onClick={save}>{ko.save}</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}
