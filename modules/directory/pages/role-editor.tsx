'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { Cia, Grade, JobRoleDto } from '../dto'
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

export function RoleEditor({ roles, canManage }: { roles: JobRoleDto[]; canManage: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [editing, setEditing] = useState<string | null>(null)
  const [draftName, setDraftName] = useState('')
  const [draftCia, setDraftCia] = useState<Cia>({ c: 1, i: 1, a: 1 })
  const [impact, setImpact] = useState<number | null>(null)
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
    setEditing(r.id); setDraftName(r.name); setDraftCia(r.cia); setError(''); setNotice('')
    const res = await fetch(`/api/directory/job-roles?impact=${r.id}`)
    setImpact(res.ok ? (await res.json()).affected : null)
  }

  async function saveEdit(r: JobRoleDto) {
    const out = await send(`/api/directory/job-roles/${r.id}`, 'PATCH', {
      version: r.version, name: draftName, cia: draftCia,
    })
    if (out) {
      setEditing(null)
      const n = (out as { regraded?: number }).regraded ?? 0
      if (n > 0) setNotice(`${n}${ko.regraded}`)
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
                <th>{ko.roleTitle}</th><th>{ko.colCia}</th><th>{ko.colPeople}</th>
                {canManage && <th className="role__actions" aria-label={ko.actions} />}
              </tr>
            </thead>
            <tbody>
              {roles.map((r) => {
                const open = editing === r.id
                return (
                  <tr key={r.id}>
                    <td>
                      {open ? (
                        <input aria-label={ko.roleTitle} value={draftName} maxLength={60}
                          onChange={(e) => setDraftName(e.target.value)} />
                      ) : r.name}
                    </td>
                    <td className="role__cia">
                      {open ? (
                        <>
                          <GradePick label="C" value={draftCia.c} disabled={busy}
                            onChange={(c) => setDraftCia({ ...draftCia, c })} />
                          <GradePick label="I" value={draftCia.i} disabled={busy}
                            onChange={(i) => setDraftCia({ ...draftCia, i })} />
                          <GradePick label="A" value={draftCia.a} disabled={busy}
                            onChange={(a) => setDraftCia({ ...draftCia, a })} />
                        </>
                      ) : `${r.cia.c} / ${r.cia.i} / ${r.cia.a}`}
                    </td>
                    <td className="role__num">{r.peopleCount}</td>
                    {canManage && (
                      <td className="role__actions">
                        {open ? (
                          <>
                            <button type="button" className="btn btn--primary" disabled={busy}
                              onClick={() => saveEdit(r)}>{ko.save}</button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => { setEditing(null); setImpact(null) }}>{ko.cancel}</button>
                          </>
                        ) : (
                          <>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => startEdit(r)}>{ko.edit}</button>
                            <button type="button" className="btn btn--danger" disabled={busy}
                              onClick={() => send(`/api/directory/job-roles/${r.id}`, 'DELETE')}>
                              {ko.remove}
                            </button>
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
        <p className="role__impact" role="status">{impact}{ko.impactOne}</p>
      )}
      {notice && <p className="role__notice" role="status">{notice}</p>}
      {error && <p className="role__error" role="alert">{error}</p>}

      {canManage && (
        <form className="role__form" onSubmit={add}>
          <div>
            <label htmlFor="role-name">{ko.roleTitle}</label>
            <input id="role-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
          </div>
          <div>
            <label htmlFor="cia-c">{ko.colCia}</label>
            <div className="role__cia">
              <GradePick label="C" value={cia.c} onChange={(c) => setCia({ ...cia, c })} />
              <GradePick label="I" value={cia.i} onChange={(i) => setCia({ ...cia, i })} />
              <GradePick label="A" value={cia.a} onChange={(a) => setCia({ ...cia, a })} />
            </div>
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        </form>
      )}
    </>
  )
}
