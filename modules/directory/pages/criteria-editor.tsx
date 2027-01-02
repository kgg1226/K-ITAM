'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CiaCriteria, CriteriaRow } from '../dto'
import { CRITERIA_MAX, CRITERIA_ROWS, DEFAULT_CRITERIA } from '../rules'
import { ko } from '../locales/ko'
import { FormGuard } from '@/core/ui/leave-guard'

const DIMS = ['c', 'i', 'a'] as const
const rowLabel = (r: CriteriaRow) => ko.aboutRows[CRITERIA_ROWS.indexOf(r)]!.label

/** 접어 둔 기준 — 1 · 2 · 3점 줄(세 기준 × 세 점수 = 9칸). "뜻" 줄은 위 더하기 식 칸의 title 로 보인다(리뷰 R-304) */
const SCORE_ROWS = CRITERIA_ROWS.filter((r) => r !== 'meaning')

/**
 * "보안 등급이란" 기준 문구 표와 "기준 편집"(screens.md "직무 및 보안 등급", 03-decisions 7-7). `job_grade` 수정 권한이 있으면 칸마다
 * 고칠 수 있다(칸당 120자, "기본 문구로 되돌리기"). **기준을 고쳐도 직무의 점수는 바뀌지 않는다** — 저장 뒤 다시 확인하라고 알린다.
 * **기준은 처음에 접혀 있다**(13-374 ② · 리뷰 R-304) — "기준 9칸 ▸" 를 누르면 펼친다(13-358 숫자 토글과 같은 aria-expanded).
 * 기준 편집을 누르면 펼치고 "뜻" 줄까지 네 줄을 고친다.
 */
export function CriteriaEditor({ criteria, canEdit }: { criteria: CiaCriteria; canEdit: boolean }) {
  const router = useRouter()
  const [editing, setEditing] = useState(false)
  const [open, setOpen] = useState(false)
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
  const rows = editing ? CRITERIA_ROWS : SCORE_ROWS
  const expanded = open || editing
  // 접힌 기준도 "페이지에서 찾기"로 찾히게 hidden="until-found"(React 19.3 은 hidden 을 참 · 거짓으로만 써서 그려진 뒤 바꿈),
  // 찾혀 펼쳐지면 버튼 상태를 맞춘다(Modern Web Guidance search-hidden-content)
  const tableRef = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = tableRef.current
    if (!el || expanded) return
    el.setAttribute('hidden', 'until-found')
    const onMatch = () => setOpen(true)
    el.addEventListener('beforematch', onMatch)
    return () => el.removeEventListener('beforematch', onMatch)
  }, [expanded])
  return (
    <>
      <div className="role__crit-bar">
        <button type="button" className="role__crit-toggle" aria-expanded={expanded} aria-controls="role-criteria"
          disabled={editing} onClick={() => setOpen((v) => !v)}>
          {ko.criteriaToggle(SCORE_ROWS.length * DIMS.length)}<span aria-hidden="true" className="role__crit-caret">{expanded ? '▾' : '▸'}</span>
        </button>
        {canEdit && !editing && (
          <button type="button" className="btn btn--sm" onClick={() => { setDraft(criteria); setEditing(true); setNotice('') }}>
            {ko.criteriaEdit}
          </button>
        )}
      </div>
      <div id="role-criteria" ref={tableRef} className="role__about-scroll" hidden={!expanded} role="region" aria-label={Object.values(ko.aboutHead).join(' · ')} tabIndex={0}>
        {editing && <FormGuard />}
        <table className="role__about-table">
          <thead>
            <tr>
              <th><span className="sr-only">{ko.criteriaHead}</span></th>
              {DIMS.map((d) => <th key={d}>{ko.aboutHead[d]}</th>)}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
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
