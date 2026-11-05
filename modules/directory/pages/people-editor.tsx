'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { PersonDto } from '../dto'
import { ko } from '../locales/ko'

type Opt = { id: string; name: string; depth?: number }

export function PeopleEditor({
  people, orgs, roles, canManage, canMarkLeft,
}: {
  people: PersonDto[]
  orgs: Opt[]
  roles: Opt[]
  canManage: boolean
  canMarkLeft: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [email, setEmail] = useState('')
  const [name, setName] = useState('')
  const [orgId, setOrgId] = useState('')
  const [roleId, setRoleId] = useState('')
  const [leaving, setLeaving] = useState<string | null>(null)
  const [retainUntil, setRetainUntil] = useState('')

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
      return false
    }
    router.refresh()
    return true
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const ok = await send('/api/directory/people', 'POST', {
      email, name, orgId: orgId || null, jobRoleId: roleId || null,
    })
    if (ok) { setEmail(''); setName('') }
  }

  const patch = (p: PersonDto, body: Record<string, unknown>) =>
    send(`/api/directory/people/${p.id}`, 'PATCH', { version: p.version, ...body })

  return (
    <>
      {people.length === 0 ? (
        <p className="people__empty">{ko.peopleEmpty}</p>
      ) : (
        <div className="people__scroll">
          <table className="people__table">
            <thead>
              <tr>
                <th>{ko.colName}</th><th>{ko.colEmail}</th><th>{ko.colOrg}</th>
                <th>{ko.colRole}</th><th>{ko.colStatus}</th><th>{ko.colAssets}</th>
                {canManage && <th className="people__actions" aria-label={ko.actions} />}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  <td>{p.name}</td>
                  <td className="people__mail">{p.email}</td>
                  <td>
                    {canManage && p.status !== 'LEFT' ? (
                      <select
                        aria-label={`${p.name} ${ko.colOrg}`} value={p.orgId ?? ''} disabled={busy}
                        onChange={(e) => patch(p, { orgId: e.target.value || null })}
                      >
                        <option value="">—</option>
                        {orgs.map((o) => (
                          <option key={o.id} value={o.id}>
                            {' '.repeat((o.depth ?? 0) * 2)}{o.name}
                          </option>
                        ))}
                      </select>
                    ) : (p.orgName ?? '')}
                  </td>
                  <td>
                    {canManage && p.status !== 'LEFT' ? (
                      <select
                        aria-label={`${p.name} ${ko.colRole}`} value={p.jobRoleId ?? ''} disabled={busy}
                        onChange={(e) => patch(p, { jobRoleId: e.target.value || null })}
                      >
                        <option value="">—</option>
                        {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    ) : (p.jobRoleName ?? '')}
                  </td>
                  <td>
                    {ko.statusLabel[p.status]}
                    {p.retainUntil && <span className="tag">{ko.retainLabel} {p.retainUntil}</span>}
                  </td>
                  <td className="people__num">{p.assetCount}</td>
                  {canManage && (
                    <td className="people__actions">
                      {p.status === 'LEFT' ? null : leaving === p.id ? (
                        <>
                          <input
                            type="date" aria-label={ko.retainLabel} value={retainUntil}
                            onChange={(e) => setRetainUntil(e.target.value)}
                          />
                          <button
                            type="button" className="btn btn--danger" disabled={busy || !retainUntil}
                            onClick={async () => {
                              if (await patch(p, { status: 'LEFT', retainUntil })) setLeaving(null)
                            }}
                          >
                            {ko.save}
                          </button>
                          <button type="button" className="btn" disabled={busy}
                            onClick={() => setLeaving(null)}>{ko.cancel}</button>
                        </>
                      ) : (
                        <>
                          {p.status === 'ACTIVE' ? (
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => patch(p, { status: 'LEAVE' })}>{ko.markLeave}</button>
                          ) : (
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => patch(p, { status: 'ACTIVE' })}>{ko.markActive}</button>
                          )}
                          {canMarkLeft && (
                            <button
                              type="button" className="btn btn--danger" disabled={busy}
                              onClick={() => {
                                setLeaving(p.id)
                                setRetainUntil('')
                                setNotice(ko.leftWarn)
                              }}
                            >
                              {ko.markLeft}
                            </button>
                          )}
                        </>
                      )}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {notice && <p className="people__notice">{notice}</p>}
      {error && <p className="people__error" role="alert">{error}</p>}

      {canManage && (
        <form className="people__form" onSubmit={add}>
          <div>
            <label htmlFor="name">{ko.colName}</label>
            <input id="name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
          </div>
          <div>
            <label htmlFor="email">{ko.colEmail}</label>
            <input id="email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
          </div>
          <div>
            <label htmlFor="org">{ko.colOrg}</label>
            <select id="org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              <option value="">—</option>
              {orgs.map((o) => (
                <option key={o.id} value={o.id}>
                  {' '.repeat((o.depth ?? 0) * 2)}{o.name}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label htmlFor="role">{ko.colRole}</label>
            <select id="role" value={roleId} onChange={(e) => setRoleId(e.target.value)}>
              <option value="">—</option>
              {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
            </select>
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
        </form>
      )}
    </>
  )
}
