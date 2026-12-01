'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DateInput } from '@/core/ui/date-input'
import type { PersonDetailDto } from '../dto'
import { ko } from '../locales/ko'
import { REVERT_REASON_MAX } from '../rules'

type Opt = { id: string; name: string; depth?: number }

/** 머리의 주 버튼 · 더 보기가 여는 칸(주소 `?edit=1` · `?do=`). 서버 화면이 고른 것 하나만 그린다. */
export type PersonActionKind = 'edit' | 'on-leave' | 'active' | 'left' | 'revert' | 'dispose'

async function call(url: string, method: string, body?: unknown): Promise<{ ok: true; data: Record<string, unknown> } | { ok: false; message: string }> {
  const res = await fetch(url, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  })
  if (!res.ok) {
    const j = await res.json().catch(() => ({ message: ko.failed }))
    return { ok: false, message: j.message ?? ko.failed }
  }
  return { ok: true, data: res.status === 204 ? {} : await res.json().catch(() => ({})) }
}

/**
 * 임직원 상세 머리 아래의 칸 하나(03-decisions ⑩ S-2, 정본 Ex06, U-12f). 임직원 목록 줄에서 하던 일과 **같은 api · 같은 확인**이다 —
 * 정보 수정(이름 · 조직 · 직무 — 직무를 바꾸면 함께 바뀔 자산 수를 먼저 보이고 한 번 더 누른다), 휴직 · 재직 복귀, 퇴사 처리(파기 예정일),
 * 퇴사 되돌리기(사유), 파기(한 번 더). 권한은 서버가 판단해 링크를 그리지 않고, api 가 다시 막는다.
 *
 * 저장하면 칸을 닫고 머리로 돌아간다(`base`). 직무 변경으로 자산 등급이 바뀌었으면 건수를 남긴 채 칸을 둔다.
 */
export function PersonAction({ kind, person, orgs, roles, base }: {
  kind: PersonActionKind
  person: PersonDetailDto
  orgs: Opt[]
  /** 직무가 보이지 않는 사람에게는 비어 온다 — 직무 칸을 그리지 않는다 */
  roles: Opt[]
  base: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [name, setName] = useState(person.name)
  const [orgId, setOrgId] = useState(person.orgId ?? '')
  const [personTitle, setPersonTitle] = useState(person.title ?? '')
  const [roleId, setRoleId] = useState(person.job?.id ?? '')
  const [confirmRole, setConfirmRole] = useState<number | null>(null)
  const [retainUntil, setRetainUntil] = useState('')
  const [reason, setReason] = useState('')
  const showJob = person.job !== undefined

  async function run(url: string, method: string, body?: unknown) {
    setBusy(true); setError(''); setNotice('')
    const out = await call(url, method, body)
    setBusy(false)
    if (!out.ok) { setError(out.message); return null }
    return out.data
  }

  function done() {
    router.push(base, { scroll: false })
    router.refresh()
  }

  async function saveEdit(e: React.FormEvent) {
    e.preventDefault()
    const roleChanged = showJob && (person.job?.id ?? '') !== roleId
    // 직무를 바꾸면 보유 자산 등급이 함께 바뀐다 — 건수를 먼저 보이고 한 번 더 누르게 한다(임직원 목록과 같다)
    if (roleChanged && confirmRole === null) {
      const res = await fetch(`/api/directory/people?impact=${person.id}`)
      const affected = res.ok ? ((await res.json()).affected as number) : 0
      if (affected > 0) { setConfirmRole(affected); return }
    }
    const body: Record<string, unknown> = { version: person.version }
    if (name.trim() !== person.name) body.name = name
    if ((person.orgId ?? '') !== orgId) body.orgId = orgId || null
    if ((person.title ?? '') !== personTitle.trim()) body.title = personTitle.trim() || null
    if (roleChanged) body.jobRoleId = roleId || null
    if (Object.keys(body).length === 1) { done(); return }
    const out = await run(`/api/directory/people/${person.id}`, 'PATCH', body)
    setConfirmRole(null)
    if (!out) return
    const regraded = (out as { regraded?: number }).regraded ?? 0
    if (regraded > 0) { setNotice(`${ko.personSaved} ${regraded}${ko.regraded}`); router.refresh(); return }
    done()
  }

  async function status(to: 'ACTIVE' | 'ON_LEAVE' | 'LEFT') {
    const out = await run(`/api/directory/people/${person.id}`, 'PATCH', {
      version: person.version, status: to, ...(to === 'LEFT' ? { retainUntil } : {}),
    })
    if (out) done()
  }

  async function post(path: string, body: Record<string, unknown>) {
    if (await run(`/api/directory/people/${person.id}/${path}`, 'POST', { version: person.version, ...body })) done()
  }

  const title = {
    edit: ko.personEditTitle, 'on-leave': ko.personToLeave, active: ko.personToActive,
    left: ko.markLeft, revert: ko.revertLeft, dispose: ko.dispose,
  }[kind]
  const danger = kind === 'left' || kind === 'dispose'

  return (
    <section className={`side-card person-action${danger ? ' is-danger' : ''}`} aria-labelledby="person-action-title">
      <div className="side-card__head">
        <h2 id="person-action-title">{title}</h2>
        <Link className="side-card__close" href={base} scroll={false} aria-label={ko.personActionClose}>×</Link>
      </div>

      {kind === 'edit' && (
        <form className="person-action__form" onSubmit={saveEdit} aria-labelledby="person-action-title">
          <div>
            <label htmlFor="person-edit-name">{ko.colName}</label>
            <input id="person-edit-name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="person-edit-org">{ko.colOrg}</label>
            <select id="person-edit-org" value={orgId} onChange={(e) => setOrgId(e.target.value)}>
              <option value="">—</option>
              {orgs.map((o) => <option key={o.id} value={o.id}>{' '.repeat((o.depth ?? 0) * 2)}{o.name}</option>)}
            </select>
          </div>
          <div>
            {/* 직책(리뷰 R-54) — 자유 입력, 비워도 됨, 40자 */}
            <label htmlFor="person-edit-title">{ko.colPersonTitle}</label>
            <input id="person-edit-title" value={personTitle} maxLength={40} autoComplete="organization-title" aria-describedby="person-edit-title-help"
              onChange={(e) => setPersonTitle(e.target.value)} />
          </div>
          {showJob && (
            <div>
              <label htmlFor="person-edit-role">{ko.colRole}</label>
              <select id="person-edit-role" value={roleId} onChange={(e) => { setRoleId(e.target.value); setConfirmRole(null) }}>
                <option value="">—</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
            </div>
          )}
          {/* 직책 도움말 — 칸 안에 두면 그 칸만 길어져 옆 칸과 줄이 어긋난다. 격자 전체 폭 한 줄 */}
          <p id="person-edit-title-help" className="form-help">{ko.titleHelp}</p>
          {confirmRole !== null && <p className="person-action__warn" role="alert">{confirmRole}{ko.moveConfirm}</p>}
          {notice && <p className="person-action__notice" role="status">{notice}</p>}
          {error && <p className="people__error" role="alert">{error}</p>}
          <div className="side-card__actions">
            <Link className="btn" href={base} scroll={false}>{ko.cancel}</Link>
            <button type="submit" className="btn btn--primary" disabled={busy}>
              {confirmRole !== null ? ko.regradeGo : ko.save}
            </button>
          </div>
        </form>
      )}

      {(kind === 'on-leave' || kind === 'active') && (
        <>
          <p className="person-action__text">{ko.personStatusWarn(kind === 'on-leave' ? 'ON_LEAVE' : 'ACTIVE')}</p>
          {error && <p className="people__error" role="alert">{error}</p>}
          <div className="side-card__actions">
            <Link className="btn" href={base} scroll={false}>{ko.cancel}</Link>
            <button type="button" className="btn btn--primary" disabled={busy}
              onClick={() => status(kind === 'on-leave' ? 'ON_LEAVE' : 'ACTIVE')}>{ko.personStatusGo}</button>
          </div>
        </>
      )}

      {kind === 'left' && (
        <>
          <p className="person-action__warn">{ko.leftWarn}</p>
          <div>
            <label htmlFor="person-retain">{ko.retainLabel}</label>
            <DateInput id="person-retain" value={retainUntil} onChange={setRetainUntil} />
          </div>
          {error && <p className="people__error" role="alert">{error}</p>}
          <div className="side-card__actions">
            <Link className="btn" href={base} scroll={false}>{ko.cancel}</Link>
            <button type="button" className="btn btn--danger" disabled={busy || !retainUntil} onClick={() => status('LEFT')}>
              {ko.markLeft}
            </button>
          </div>
        </>
      )}

      {kind === 'revert' && (
        <>
          <p className="person-action__text">{ko.revertWarn}</p>
          <div>
            <label htmlFor="person-revert-reason">{ko.revertReason}</label>
            <input id="person-revert-reason" value={reason} maxLength={REVERT_REASON_MAX} onChange={(e) => setReason(e.target.value)} />
          </div>
          {error && <p className="people__error" role="alert">{error}</p>}
          <div className="side-card__actions">
            <Link className="btn" href={base} scroll={false}>{ko.cancel}</Link>
            <button type="button" className="btn btn--primary" disabled={busy || !reason.trim()} onClick={() => post('revert-left', { reason })}>
              {ko.revertConfirm}
            </button>
          </div>
        </>
      )}

      {kind === 'dispose' && (
        <>
          <p className="person-action__warn">{ko.disposeWarn}</p>
          {error && <p className="people__error" role="alert">{error}</p>}
          <div className="side-card__actions">
            <Link className="btn" href={base} scroll={false}>{ko.cancel}</Link>
            <button type="button" className="btn btn--danger" disabled={busy} onClick={() => post('dispose', {})}>
              {ko.disposeConfirm}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
