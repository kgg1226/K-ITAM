'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { PersonDto } from '../dto'
import { ko } from '../locales/ko'
import { REVERT_REASON_MAX } from '../rules'
import { DateInput } from '@/core/ui/date-input'
import { showDate } from '@/core/ui/date'
import { assetListHref, jobRoleHref, orgHref, personHref } from '@/core/ui/links'

type Opt = { id: string; name: string; depth?: number }

export function PeopleEditor({
  locale, people, orgs, roles, canManage, canMarkLeft, showEmail, showJob, showAssets,
}: {
  locale: string
  people: PersonDto[]
  orgs: Opt[]
  roles: Opt[]
  canManage: boolean
  canMarkLeft: boolean
  /** 정보 공개 범위 — 숨긴 열은 머리째 그리지 않는다(단계 U-4) */
  showEmail: boolean
  showJob: boolean
  /** 보유 자산 수 — `asset.holder` 가 숨김이면 열이 없다. 본인 줄의 수만 오는 사람에게도 열을 그리지 않는다 */
  showAssets: boolean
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
  // 파기는 되돌릴 수 없다 — 한 번 더 확인받는다(03-flows 18).
  const [disposing, setDisposing] = useState<string | null>(null)
  // 퇴사 되돌리기 — 파기 전에만, 사유를 받는다(01-structure R-23).
  const [reverting, setReverting] = useState<string | null>(null)
  const [reason, setReason] = useState('')
  const [retainUntil, setRetainUntil] = useState('')
  // 직무를 옮기면 보유 자산 등급이 함께 바뀐다. 건수를 보여주고 한 번 더 확인받는다.
  const [moving, setMoving] = useState<
    { personId: string; roleId: string | null; affected: number } | null
  >(null)
  // 일괄 갱신이 중간에 끊겼을 때 남은 건수.
  const [pending, setPending] = useState<{ personId: string; count: number } | null>(null)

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

  async function add(e: React.FormEvent) {
    e.preventDefault()
    const ok = await send('/api/directory/people', 'POST', {
      email, name, orgId: orgId || null, jobRoleId: roleId || null,
    })
    if (ok) { setEmail(''); setName('') }
  }

  const patch = (p: PersonDto, body: Record<string, unknown>) =>
    send(`/api/directory/people/${p.id}`, 'PATCH', { version: p.version, ...body })

  async function loadPending(personId: string) {
    const res = await fetch(`/api/directory/people?pending=${personId}`)
    if (!res.ok) return
    const count = (await res.json()).affected as number
    setPending(count > 0 ? { personId, count } : null)
  }

  /** 직무를 고르면 바로 저장하지 않는다. 함께 바뀔 자산이 있으면 먼저 건수를 보여준다. */
  async function pickRole(p: PersonDto, roleId: string | null) {
    setError(''); setNotice(''); setPending(null)
    const res = await fetch(`/api/directory/people?impact=${p.id}`)
    const affected = res.ok ? ((await res.json()).affected as number) : 0
    if (affected === 0) { await saveRole(p, roleId); return }
    setMoving({ personId: p.id, roleId, affected })
  }

  async function saveRole(p: PersonDto, roleId: string | null) {
    const out = await patch(p, { jobRoleId: roleId })
    setMoving(null)
    if (!out) return
    const { regraded = 0, skipped = 0 } = out as { regraded?: number; skipped?: number }
    if (regraded > 0) setNotice(`${regraded}${ko.regraded}`)
    if (skipped > 0) await loadPending(p.id)
  }

  async function continueRegrade(personId: string) {
    const out = await send(`/api/directory/people/${personId}/regrade`, 'POST')
    if (!out) return
    setNotice(`${(out as { regraded?: number }).regraded ?? 0}${ko.regraded}`)
    await loadPending(personId)
  }

  return (
    <>
      {people.length === 0 ? (
        <p className="people__empty">{ko.peopleEmpty}</p>
      ) : (
        <div className="people__scroll">
          <table className="people__table">
            <thead>
              <tr>
                <th>{ko.colName}</th>{showEmail && <th>{ko.colEmail}</th>}<th>{ko.colOrg}</th>
                {showJob && <th>{ko.colRole}</th>}<th>{ko.colStatus}</th>{showAssets && <th>{ko.colAssets}</th>}
                {canManage && <th className="people__actions" aria-label={ko.actions} />}
              </tr>
            </thead>
            <tbody>
              {people.map((p) => (
                <tr key={p.id}>
                  {/* 이름을 누르면 임직원 상세(단계 U-8) */}
                  <td><Link href={personHref(locale, p.id)}>{p.name}</Link></td>
                  {showEmail && <td className="people__mail">{p.email}</td>}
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
                    ) : p.orgId && p.orgName ? <Link href={orgHref(locale, p.orgId)}>{p.orgName}</Link> : (p.orgName ?? '')}
                  </td>
                  {showJob && <td>
                    {canManage && p.status !== 'LEFT' ? (
                      <select
                        aria-label={`${p.name} ${ko.colRole}`} disabled={busy}
                        value={
                          moving?.personId === p.id
                            ? (moving.roleId ?? '')
                            : (p.jobRoleId ?? '')
                        }
                        onChange={(e) => pickRole(p, e.target.value || null)}
                      >
                        <option value="">—</option>
                        {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    ) : p.jobRoleId && p.jobRoleName ? <Link href={jobRoleHref(locale, p.jobRoleId)}>{p.jobRoleName}</Link> : (p.jobRoleName ?? '')}
                  </td>}
                  <td>
                    {ko.personStatus[p.status]}
                    {p.disposed ? (
                      <span className="tag tag--quiet">{ko.disposed}</span>
                    ) : (
                      p.retainUntil && <span className="tag">{ko.retainLabel} {showDate(p.retainUntil)}</span>
                    )}
                  </td>
                  {/* 보유 자산 n대 → 그 사람으로 거른 자산 목록(step-U 연결 이동 표). 0 이면 숫자만 */}
                  {showAssets && (
                    <td className="people__num">
                      {p.assetCount ? <Link href={assetListHref(locale, { holderId: p.id })}>{p.assetCount}</Link> : (p.assetCount ?? '')}
                    </td>
                  )}
                  {canManage && (
                    <td className="people__actions">
                      {p.status === 'LEFT' ? (
                        canMarkLeft && !p.disposed && reverting === p.id ? (
                          <>
                            <input
                              className="people__reason"
                              aria-label={`${p.name} ${ko.revertReason}`} placeholder={ko.revertReason}
                              value={reason} maxLength={REVERT_REASON_MAX} onChange={(e) => setReason(e.target.value)}
                            />
                            <button
                              type="button" className="btn btn--primary" disabled={busy || !reason.trim()}
                              onClick={async () => {
                                if (await send(`/api/directory/people/${p.id}/revert-left`, 'POST', { version: p.version, reason })) {
                                  setReverting(null)
                                }
                              }}
                            >
                              {ko.revertConfirm}
                            </button>
                            <button type="button" className="btn" disabled={busy}
                              onClick={() => { setReverting(null); setNotice('') }}>{ko.cancel}</button>
                          </>
                        ) : canMarkLeft && p.disposable ? (
                          disposing === p.id ? (
                            <>
                              <span className="people__warn">{ko.disposeWarn}</span>
                              <button
                                type="button" className="btn btn--danger" disabled={busy}
                                onClick={async () => {
                                  if (await send(`/api/directory/people/${p.id}/dispose`, 'POST', { version: p.version })) setDisposing(null)
                                }}
                              >
                                {ko.disposeConfirm}
                              </button>
                              <button type="button" className="btn" disabled={busy}
                                onClick={() => setDisposing(null)}>{ko.cancel}</button>
                            </>
                          ) : (
                            <>
                              <button type="button" className="btn" disabled={busy}
                                onClick={() => { setReverting(p.id); setReason(''); setNotice(ko.revertWarn) }}>{ko.revertLeft}</button>
                              <button type="button" className="btn btn--danger" disabled={busy}
                                onClick={() => setDisposing(p.id)}>{ko.dispose}</button>
                            </>
                          )
                        ) : canMarkLeft && !p.disposed ? (
                          <button type="button" className="btn" disabled={busy}
                            onClick={() => { setReverting(p.id); setReason(''); setNotice(ko.revertWarn) }}>{ko.revertLeft}</button>
                        ) : null
                      ) : leaving === p.id ? (
                        <>
                          <DateInput aria-label={ko.retainLabel} value={retainUntil} onChange={setRetainUntil} />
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
                              onClick={() => patch(p, { status: 'ON_LEAVE' })}>{ko.markOnLeave}</button>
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

      {moving && (
        <p className="people__notice" role="alert">
          {moving.affected}{ko.moveConfirm}{' '}
          <button
            type="button" className="btn btn--primary" disabled={busy}
            onClick={() => {
              const p = people.find((x) => x.id === moving.personId)
              if (p) saveRole(p, moving.roleId)
            }}
          >
            {ko.regradeGo}
          </button>
          <button type="button" className="btn" disabled={busy}
            onClick={() => setMoving(null)}>{ko.cancel}</button>
        </p>
      )}
      {pending && (
        <p className="people__notice" role="alert">
          {pending.count}{ko.pendingLeft}{' '}
          <button type="button" className="btn" disabled={busy}
            onClick={() => continueRegrade(pending.personId)}>{ko.pendingGo}</button>
        </p>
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
