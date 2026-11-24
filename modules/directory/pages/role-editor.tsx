'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Cia, Grade, JobRoleDto } from '../dto'
import { securityGrade } from '@/core/domain/security-grade'
import { GradeTag } from '@/core/ui/grade-tag'
import { ko } from '../locales/ko'

const GRADES: Grade[] = [1, 2, 3]

function GradePick({
  label, value, onChange, disabled,
}: { label: string; value: Grade; onChange: (g: Grade) => void; disabled?: boolean }) {
  return (
    <select
      aria-label={label} value={value} disabled={disabled}
      onChange={(e) => onChange(Number(e.target.value) as Grade)}
    >
      {GRADES.map((g) => <option key={g} value={g}>{g}</option>)}
    </select>
  )
}

/**
 * CIA 점수 고르기 — **점수는 여기서만 보인다**(screens.md "직무 및 보안 등급"). 고른 결과의 보안 등급을 옆에 보인다.
 */
function CiaPick({ value, onChange, disabled }: { value: Cia; onChange: (v: Cia) => void; disabled?: boolean }) {
  return (
    <span className="role__cia" role="group" aria-label={ko.ciaPick}>
      <span className="role__pick-label">{ko.ciaPick}</span>
      <GradePick label="C" value={value.c} disabled={disabled} onChange={(c) => onChange({ ...value, c })} />
      <GradePick label="I" value={value.i} disabled={disabled} onChange={(i) => onChange({ ...value, i })} />
      <GradePick label="A" value={value.a} disabled={disabled} onChange={(a) => onChange({ ...value, a })} />
      <span className="role__pick-label">{ko.gradeResult}</span>
      <GradeTag grade={securityGrade(value.c, value.i, value.a)} />
    </span>
  )
}

/** `canDelete` — 직무 지우기는 `job_grade` 삭제다(05-questions U3-9). 고치기는 수정이다. */
/** `picked` — 기본 라이선스 조각을 펼친 직무(`?role=`, 단계 U-8). 줄마다 "기본 라이선스" 로 고른다 */
export function RoleEditor({ roles, canManage, canDelete, picked = null }: {
  roles: JobRoleDto[]; canManage: boolean; canDelete: boolean; picked?: string | null
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [draftCia, setDraftCia] = useState<Cia>({ c: 1, i: 1, a: 1 })
  const [impact, setImpact] = useState<number | null>(null)
  // 영향 범위를 보고도 한 번 더 누르게 한다 — 등급 변경은 자산 여러 건을 동시에 바꾼다.
  const [confirming, setConfirming] = useState(false)
  // 일괄 갱신이 중간에 끊겼을 때 남은 건수. 직무 저장과 무관하게 이어 갱신할 수 있다.
  const [pending, setPending] = useState<{ roleId: string; count: number } | null>(null)
  const [name, setName] = useState('')
  const [cia, setCia] = useState<Cia>({ c: 1, i: 1, a: 1 })

  async function send(url: string, method: string, body?: unknown) {
    setBusy(true); setError(''); setNotice('')
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return null
    }
    router.refresh()
    return res.status === 204 ? {} : await res.json().catch(() => ({}))
  }

  /** 수정에 들어가면 영향 범위를 먼저 읽어 보여준다 — 설계 1단계. */
  async function startEdit(r: JobRoleDto) {
    setEditing(r.id); setDraftName(r.name); setDraftCia(r.cia)
    setError(''); setNotice(''); setConfirming(false); setPending(null)
    const res = await fetch(`/api/directory/job-roles?impact=${r.id}`)
    setImpact(res.ok ? (await res.json()).affected : null)
  }

  function closeEdit() {
    setEditing(null); setImpact(null); setConfirming(false)
  }

  /** 아직 등급을 물려받지 못한 자산이 남았는지 본다. */
  async function loadPending(roleId: string) {
    const res = await fetch(`/api/directory/job-roles?pending=${roleId}`)
    if (!res.ok) return
    const count = (await res.json()).affected as number
    setPending(count > 0 ? { roleId, count } : null)
  }

  async function saveEdit(r: JobRoleDto) {
    // 등급이 바뀌는데 물려받은 자산이 있으면 한 번 더 확인한다.
    const gradeChanged =
      draftCia.c !== r.cia.c || draftCia.i !== r.cia.i || draftCia.a !== r.cia.a
    if (gradeChanged && impact !== null && impact > 0 && !confirming) {
      setConfirming(true)
      return
    }

    const out = await send(`/api/directory/job-roles/${r.id}`, 'PATCH', {
      version: r.version, name: draftName, cia: draftCia,
    })
    if (out) {
      closeEdit()
      const { regraded = 0, skipped = 0 } = out as { regraded?: number; skipped?: number }
      if (regraded > 0) setNotice(`${regraded}${ko.regraded}`)
      // 건너뛴 건이 있으면 남은 건수를 보여주고 이어 갱신할 길을 준다.
      if (skipped > 0) await loadPending(r.id)
    }
  }

  async function continueRegrade(roleId: string) {
    const out = await send(`/api/directory/job-roles/${roleId}/regrade`, 'POST')
    if (out) {
      const { regraded = 0 } = out as { regraded?: number }
      setNotice(`${regraded}${ko.regraded}`)
      await loadPending(roleId)
    }
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (await send('/api/directory/job-roles', 'POST', { name, cia })) setName('')
  }

  return (
    <>
      {roles.length === 0 ? (
        <p className="role__empty">{ko.roleEmpty}</p>
      ) : (
        <div className="role__scroll">
          <table className="role__table">
            <thead>
              <tr>
                <th>{ko.colRole}</th><th>{ko.colPeople}</th><th>{ko.colGrade}</th><th>{ko.roleDefaults}</th>
                {canManage && <th className="role__actions" aria-label={ko.actions} />}
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => {
                const open = editing === r.id
                return (
                  <tr key={r.id} className={picked === r.id ? 'is-picked' : undefined}>
                    <td>
                      {open ? (
                        <input aria-label={ko.colRole} value={draftName} maxLength={60}
                          onChange={(e) => setDraftName(e.target.value)} />
                      ) : r.name}
                    </td>
                    <td className="role__num">{r.peopleCount}</td>
                    <td className={open ? 'role__edit' : undefined}>
                      {open ? (
                        <CiaPick value={draftCia} disabled={busy} onChange={setDraftCia} />
                      ) : (
                        // 목록은 등급만 보인다 — 점수와 합계는 보이지 않는다(03-decisions 7-2)
                        <GradeTag grade={securityGrade(r.cia.c, r.cia.i, r.cia.a)} />
                      )}
                    </td>
                    <td>
                      {/* 기본 라이선스는 account 의 조각이다 — 이 화면은 고른 직무만 넘긴다(04-architecture) */}
                      <Link href={`?role=${r.id}#job-defaults`} aria-current={picked === r.id ? 'true' : undefined}>
                        {ko.roleDefaults}
                      </Link>
                    </td>
                    {canManage && (
                      <td className="role__actions">
                        {open ? (
                          <>
                            <button type="button" className="btn btn--primary" disabled={busy}
                              onClick={() => saveEdit(r)}>
                              {confirming ? ko.regradeGo : ko.save}
                            </button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={closeEdit}>{ko.cancel}</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => startEdit(r)}>{ko.edit}</button>
                            {canDelete && (
                              <button type="button" className="btn btn--danger" disabled={busy}
                                onClick={() => send(`/api/directory/job-roles/${r.id}`, 'DELETE')}>
                                {ko.remove}
                              </button>
                            )}
                          </>
                        )}
                      </td>
                    )}
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {editing && impact !== null && impact > 0 && (
        <p className="role__impact" role={confirming ? 'alert' : 'status'}>
          {impact}{confirming ? ko.regradeConfirm : ko.impactOne}
        </p>
      )}
      {pending && (
        <p className="role__impact" role="alert">
          {pending.count}{ko.pendingLeft}{' '}
          <button type="button" className="btn" disabled={busy}
            onClick={() => continueRegrade(pending.roleId)}>{ko.pendingGo}</button>
        </p>
      )}
      {notice && <p className="role__notice" role="status">{notice}</p>}
      {error && <p className="role__error" role="alert">{error}</p>}

      {canManage && (
        <form className="role__form" onSubmit={add}>
          <div>
            <label htmlFor="role-name">{ko.colRole}</label>
            <input id="role-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
          </div>
          <div>
            <CiaPick value={cia} onChange={setCia} />
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        </form>
      )}
    </>
  )
}
