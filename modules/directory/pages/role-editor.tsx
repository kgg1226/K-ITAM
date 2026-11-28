'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Cia, Grade, JobRoleDto } from '../dto'
import { securityGrade } from '@/core/domain/security-grade'
import { GradeTag } from '@/core/ui/grade-tag'
import { ko } from '../locales/ko'

const GRADES: Grade[] = [1, 2, 3]

/** 1 · 2 · 3 점 고르기 — 단추 셋(정본 Ex09). 고른 점수는 `aria-pressed` 로 읽힌다. */
function ScoreSeg({ label, value, onChange, disabled }: {
  label: string; value: Grade; onChange: (g: Grade) => void; disabled?: boolean
}) {
  return (
    <div className="role__score">
      <span className="role__score-label">{label}</span>
      <div className="lv-seg" role="group" aria-label={label}>
        {GRADES.map((g) => (
          <button
            key={g} type="button" disabled={disabled}
            className={`lv-seg__b${g === value ? ' on' : ''}`}
            aria-pressed={g === value} onClick={() => onChange(g)}
          >
            {g}
          </button>
        ))}
      </div>
    </div>
  )
}

/**
 * CIA 점수 고르기 — **점수는 여기서만 보인다**(screens.md "직무 및 보안 등급"). 고른 결과의 보안 등급을 아래에 보인다.
 */
function CiaPick({ value, onChange, disabled }: { value: Cia; onChange: (v: Cia) => void; disabled?: boolean }) {
  return (
    <fieldset className="role__cia">
      <legend>{ko.ciaPick}</legend>
      <ScoreSeg label={ko.aboutHead.c} value={value.c} disabled={disabled} onChange={(c) => onChange({ ...value, c })} />
      <ScoreSeg label={ko.aboutHead.i} value={value.i} disabled={disabled} onChange={(i) => onChange({ ...value, i })} />
      <ScoreSeg label={ko.aboutHead.a} value={value.a} disabled={disabled} onChange={(a) => onChange({ ...value, a })} />
      <p className="role__result">
        <span className="role__score-label">{ko.gradeResult}</span>
        <GradeTag grade={securityGrade(value.c, value.i, value.a)} />
      </p>
    </fieldset>
  )
}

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
 * 고른 직무의 수정 칸(우측, 03-decisions ⑩ S-4 · 정본 Ex09) — 이름 · C · I · A · 결과 등급 · 영향 자산 경고 · 저장.
 * **점수가 하나라도 바뀌고 물려받은 자산이 있으면 한 번 더 누르게 한다** — 등급 변경은 자산 여러 건을 함께 바꾼다(03-flows).
 * 일괄 갱신이 중간에 끊기면 남은 건수와 "이어 갱신" 을 보인다. 기본 라이선스는 이 칸이 아니라 아래 조각(`job.detail`)이 따로 저장한다
 * (05-questions U12-21 — 답을 받기 전에는 지금처럼 구역마다 저장).
 *
 * `canDelete` — 직무 지우기는 `job_grade` 삭제다(05-questions U3-9). `closeHref` — 고르기를 푸는 주소.
 */
export function RoleEdit({ role, canManage, canDelete, closeHref }: {
  role: JobRoleDto; canManage: boolean; canDelete: boolean; closeHref: string
}) {
  const router = useRouter()
  const [name, setName] = useState(role.name)
  const [cia, setCia] = useState<Cia>(role.cia)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState<number | null>(null)

  const scoreChanged = cia.c !== role.cia.c || cia.i !== role.cia.i || cia.a !== role.cia.a

  async function loadPending() {
    const res = await fetch(`/api/directory/job-roles?pending=${role.id}`)
    if (!res.ok) return
    const count = (await res.json()).affected as number
    setPending(count > 0 ? count : null)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (scoreChanged && role.inheritedAssets > 0 && !confirming) {
      setConfirming(true)
      return
    }
    setBusy(true); setError(''); setNotice('')
    const out = await call(`/api/directory/job-roles/${role.id}`, 'PATCH', { version: role.version, name, cia })
    setBusy(false)
    if (!out.ok) { setError(out.message); return }
    setConfirming(false)
    const { regraded = 0, skipped = 0 } = out.data as { regraded?: number; skipped?: number }
    if (regraded > 0) setNotice(`${regraded}${ko.regraded}`)
    // 건너뛴 건이 있으면 남은 건수를 보여주고 이어 갱신할 길을 준다.
    if (skipped > 0) await loadPending()
    router.refresh()
  }

  async function continueRegrade() {
    setBusy(true); setError('')
    const out = await call(`/api/directory/job-roles/${role.id}/regrade`, 'POST')
    setBusy(false)
    if (!out.ok) { setError(out.message); return }
    setNotice(`${(out.data as { regraded?: number }).regraded ?? 0}${ko.regraded}`)
    await loadPending()
    router.refresh()
  }

  async function remove() {
    setBusy(true); setError('')
    const out = await call(`/api/directory/job-roles/${role.id}`, 'DELETE')
    setBusy(false)
    if (!out.ok) { setError(out.message); return }
    router.push(closeHref)
    router.refresh()
  }

  return (
    <form className="side-card role__edit-card" onSubmit={save} aria-label={`${role.name} ${ko.roleEditTitle}`}>
      <div className="side-card__head">
        <h2>{role.name} <span className="side-card__sub">{ko.roleEditTitle}</span></h2>
        <Link className="side-card__close" href={closeHref} scroll={false} aria-label={ko.cancel}>×</Link>
      </div>
      <div>
        <label htmlFor="role-edit-name">{ko.colRole}</label>
        <input id="role-edit-name" value={name} maxLength={60} required disabled={!canManage}
          onChange={(e) => setName(e.target.value)} />
      </div>
      <CiaPick value={cia} disabled={!canManage || busy} onChange={(v) => { setCia(v); setConfirming(false) }} />
      {/* 점수를 바꾸면 물려받은 자산이 함께 바뀐다 — 영향 수를 먼저 보이고, 저장을 한 번 더 누르게 한다 */}
      {role.inheritedAssets > 0 && (
        <p className={`role__impact${confirming ? ' is-confirm' : ''}`} role={confirming ? 'alert' : 'note'}>
          {confirming ? `${role.inheritedAssets}${ko.regradeConfirm}` : ko.impactWarn(role.inheritedAssets)}
        </p>
      )}
      {pending !== null && (
        <p className="role__impact" role="alert">
          {pending}{ko.pendingLeft}{' '}
          <button type="button" className="btn" disabled={busy} onClick={continueRegrade}>{ko.pendingGo}</button>
        </p>
      )}
      {notice && <p className="role__notice" role="status">{notice}</p>}
      {error && <p className="role__error" role="alert">{error}</p>}
      {canManage && (
        <div className="side-card__actions">
          {canDelete && (
            <button type="button" className="btn btn--danger side-card__left" disabled={busy} onClick={remove}>
              {ko.remove}
            </button>
          )}
          <Link className="btn" href={closeHref} scroll={false}>{ko.cancel}</Link>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {confirming ? ko.regradeGo : ko.save}
          </button>
        </div>
      )}
    </form>
  )
}

/** 새 직무(우측, 머리의 "직무 추가" 가 `?new=1` 로 연다 — S-2). */
export function RoleAdd({ closeHref }: { closeHref: string }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [cia, setCia] = useState<Cia>({ c: 1, i: 1, a: 1 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const out = await call('/api/directory/job-roles', 'POST', { name, cia })
    setBusy(false)
    if (!out.ok) { setError(out.message); return }
    router.push(closeHref)
    router.refresh()
  }

  return (
    <form className="side-card" onSubmit={add} aria-label={ko.roleNewTitle}>
      <div className="side-card__head">
        <h2>{ko.roleNewTitle}</h2>
        <Link className="side-card__close" href={closeHref} scroll={false} aria-label={ko.cancel}>×</Link>
      </div>
      <div>
        <label htmlFor="role-name">{ko.colRole}</label>
        <input id="role-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
      </div>
      <CiaPick value={cia} disabled={busy} onChange={setCia} />
      {error && <p className="role__error" role="alert">{error}</p>}
      <div className="side-card__actions">
        <Link className="btn" href={closeHref} scroll={false}>{ko.cancel}</Link>
        <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
      </div>
    </form>
  )
}
