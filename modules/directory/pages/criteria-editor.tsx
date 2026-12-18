'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CiaCriteria, CriteriaRow } from '../dto'
import { CRITERIA_MAX, CRITERIA_ROWS, DEFAULT_CRITERIA } from '../rules'
import { ko } from '../locales/ko'

const DIMS = ['c', 'i', 'a'] as const
const rowLabel = (r: CriteriaRow) => ko.aboutRows[CRITERIA_ROWS.indexOf(r)]!.label

/**
 * "보안 등급이란" 기준 문구 표와 "기준 편집"(screens.md "직무 및 보안 등급", 03-decisions 7-7). `job_grade` 수정 권한이 있으면 칸마다
 * 고칠 수 있다(칸당 120자, "기본 문구로 되돌리기"). **기준을 고쳐도 직무의 점수는 바뀌지 않는다** — 저장 뒤 다시 확인하라고 알린다.
 */
export function CriteriaEditor({ criteria, canEdit }: { criteria: CiaCriteria; canEdit: boolean }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState<CiaCriteria>(criteria)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  async function save() {
    setBusy(true); setError(''); setNotice('')
    const res = await fetch('/api/directory/cia-criteria', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ criteria: draft }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    const j = (await res.json()) as { changed: boolean }
    setEditing(false)
    setNotice(j.changed ? ko.criteriaSaved : ko.criteriaSame)
    router.refresh()
  }

  const shown = editing ? draft : criteria
  return (
    <>
      {canEdit && !editing && (
        <button type="button" className="btn role__about-edit" onClick={() => { setDraft(criteria); setEditing(true); setNotice('') }}>
          {ko.criteriaEdit}
        </button>
      )}
      <div className="role__about-scroll" role="region" aria-label={Object.values(ko.aboutHead).join(' · ')} tabIndex={0}>
        <table className="role__about-table">
          <thead>
            <tr>
              <th><span className="sr-only">기준</span></th>
              {DIMS.map((d) => <th key={d}>{ko.aboutHead[d]}</th>)}
            </tr>
          </thead>
          <tbody>
            {CRITERIA_ROWS.map((r) => (
              <tr key={r}>
                <th scope="row">{rowLabel(r)}</th>
                {DIMS.map((d) => (
                  <td key={d}>
                    {editing ? (
                      <textarea
                        aria-label={`${ko.aboutHead[d]} ${rowLabel(r)}`}
                        value={shown[d][r]} maxLength={CRITERIA_MAX} rows={3} disabled={busy}
                        onChange={(e) => setDraft((prev) => ({ ...prev, [d]: { ...prev[d], [r]: e.target.value } }))}
                      />
                    ) : shown[d][r]}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {editing && (
        <div className="role__about-actions">
          <button type="button" className="btn" disabled={busy} onClick={() => setDraft(DEFAULT_CRITERIA)}>{ko.criteriaReset}</button>
          <span className="form-help">{ko.criteriaHelp(CRITERIA_MAX)}</span>
          <button type="button" className="btn" disabled={busy} onClick={() => { setEditing(false); setError('') }}>{ko.cancel}</button>
          <button type="button" className="btn btn--primary" disabled={busy} onClick={save}>{ko.save}</button>
        </div>
      )}
      {notice && <p className="role__notice" role="status">{notice}</p>}
      {error && <p className="role__error" role="alert">{error}</p>}
    </>
  )
}
