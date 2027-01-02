'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { Cia, CiaCriteria, Grade, JobRoleDto } from '../dto'
import { securityGrade } from '@/core/domain/security-grade'
import { GradeTag } from '@/core/ui/grade-tag'
import { sendWithConfirm, useConfirm, withConfirm } from '@/core/ui/confirm-dialog'
import { ko } from '../locales/ko'
import { FormGuard, formSaved } from '@/core/ui/leave-guard'

const GRADES: Grade[] = [1, 2, 3]

/**
 * 1 · 2 · 3 점 고르기 — 단추 셋(정본 Ex09). 고른 점수는 `aria-pressed` 로 읽힌다.
 * 점수마다 title 로 그 기준 문장(설치처가 고친 값, 13-374 ② · 리뷰 R-304) — 화면의 기준 표는 접혀 있다.
 */
function ScoreSeg({ label, value, onChange, disabled, titles }: {
  label: string; value: Grade; onChange: (g: Grade) => void; disabled?: boolean; titles: Record<'1' | '2' | '3', string>
}) {
  return (
    <div className="role__score">
      <span className="role__score-label">{label}</span>
      <div className="lv-seg" role="group" aria-label={label} data-leave-value={value}>
        {GRADES.map((g) => (
          <button
            key={g} type="button" disabled={disabled}
            className={`lv-seg__b${g === value ? ' on' : ''}`}
            aria-pressed={g === value} title={titles[String(g) as '1' | '2' | '3']} onClick={() => onChange(g)}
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
function CiaPick({ value, onChange, disabled, criteria }: {
  value: Cia; onChange: (v: Cia) => void; disabled?: boolean; criteria: CiaCriteria
}) {
  return (
    <fieldset className="role__cia">
      <legend>{ko.ciaPick}</legend>
      <ScoreSeg label={ko.aboutHead.c} value={value.c} disabled={disabled} titles={criteria.c} onChange={(c) => onChange({ ...value, c })} />
      <ScoreSeg label={ko.aboutHead.i} value={value.i} disabled={disabled} titles={criteria.i} onChange={(i) => onChange({ ...value, i })} />
      <ScoreSeg label={ko.aboutHead.a} value={value.a} disabled={disabled} titles={criteria.a} onChange={(a) => onChange({ ...value, a })} />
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
export function RoleEdit({ role, canManage, canDelete, closeHref, criteria }: {
  role: JobRoleDto; canManage: boolean; canDelete: boolean; closeHref: string; criteria: CiaCriteria
}) {
  const router = useRouter()
  const { ask, dialog } = useConfirm()
  const [name, setName] = useState(role.name)
  const [cia, setCia] = useState<Cia>(role.cia)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [confirming, setConfirming] = useState(false)
  const [pending, setPending] = useState<number | null>(null)

  const blocked = role.peopleCount > 0 || role.inheritedAssets > 0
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
    formSaved()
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

  // 기본 라이선스가 지정되어 있으면 서버가 409 와 영향 줄을 돌려주고 확인 창을 연다(confirm-0101, 리뷰 R-389)
  async function remove() {
    setBusy(true); setError('')
    const url = `/api/directory/job-roles/${role.id}`
    const res = await sendWithConfirm(
      (confirmed) => fetch(withConfirm(url, confirmed), { method: 'DELETE' }),
      (lines) => ask({ title: ko.roleDeleteTitle(role.name), lines, action: ko.remove, danger: true }),
    )
    setBusy(false)
    if (!res) return
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.push(closeHref)
    router.refresh()
  }

  return (
    <>
    {dialog}
    <form className="side-card role__edit-card" onSubmit={save} aria-label={`${role.name} ${ko.roleEditTitle}`}>
      <FormGuard />
      <div className="side-card__head">
        <h2>{role.name} <span className="side-card__sub">{ko.roleEditTitle}</span></h2>
        <Link className="side-card__close" href={closeHref} scroll={false} data-leave-ok aria-label={ko.cancel}>×</Link>
      </div>
      <div>
        <label htmlFor="role-edit-name">{ko.colRole}</label>
        <input id="role-edit-name" value={name} maxLength={60} required disabled={!canManage}
          onChange={(e) => setName(e.target.value)} />
      </div>
      <CiaPick value={cia} disabled={!canManage || busy} criteria={criteria} onChange={(v) => { setCia(v); setConfirming(false) }} />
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
            // 인원이나 적용 자산이 있으면 서버가 막으므로 흐리게 두고 이유는 title(13-374 ② · 리뷰 R-304 — 표 아래 주석을 옮김)
            blocked ? (
              <button type="button" className="btn btn--danger side-card__left" aria-disabled="true" title={ko.removeBlocked}>
                {ko.remove}
              </button>
            ) : (
              <button type="button" className="btn btn--danger side-card__left" disabled={busy} onClick={remove}>
                {ko.remove}
              </button>
            )
          )}
          <Link className="btn" href={closeHref} scroll={false} data-leave-ok>{ko.cancel}</Link>
          <button type="submit" className="btn btn--primary" disabled={busy}>
            {confirming ? ko.regradeGo : ko.save}
          </button>
        </div>
      )}
    </form>
    </>
  )
}

/**
 * 폼 안의 `extra.<모듈 id>` 이름 칸을 모은다 — 위 층 모듈의 조각(`job.new`)이 고른 값을 실어 둔 숨은 칸이다(03-decisions 13-93).
 * 값은 JSON 문자열이고 이 화면은 뜻을 모른다. 읽을 수 없는 값은 그대로 보내 서버의 갈고리가 막게 한다
 */
function extrasOf(form: HTMLFormElement): Record<string, unknown> | undefined {
  const out: Record<string, unknown> = {}
  for (const [name, value] of new FormData(form)) {
    if (!name.startsWith('extra.') || typeof value !== 'string') continue
    try { out[name.slice('extra.'.length)] = JSON.parse(value) } catch { out[name.slice('extra.'.length)] = value }
  }
  return Object.keys(out).length > 0 ? out : undefined
}

/**
 * 새 직무(우측, 머리의 "직무 추가" 가 `?new=1` 로 연다 — S-2). `children` 은 core 의 조각 자리 `job.new` — 기본 라이선스 고르기
 * (account)가 여기 그려진다(03-decisions 13-59 · 13-93). 이 화면은 조각을 모르고, 조각이 폼에 실은 값만 함께 보낸다.
 */
export function RoleAdd({ closeHref, children, criteria }: { closeHref: string; children?: ReactNode; criteria: CiaCriteria }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [cia, setCia] = useState<Cia>({ c: 1, i: 1, a: 1 })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const extra = extrasOf(e.currentTarget as HTMLFormElement)
    const out = await call('/api/directory/job-roles', 'POST', { name, cia, ...(extra ? { extra } : {}) })
    setBusy(false)
    if (!out.ok) { setError(out.message); return }
    router.push(closeHref)
    router.refresh()
  }

  return (
    <form className="side-card" onSubmit={add} aria-label={ko.roleNewTitle}>
      <FormGuard />
      <div className="side-card__head">
        <h2>{ko.roleNewTitle}</h2>
        <Link className="side-card__close" href={closeHref} scroll={false} data-leave-ok aria-label={ko.cancel}>×</Link>
      </div>
      <div>
        <label htmlFor="role-name">{ko.colRole}</label>
        <input id="role-name" value={name} onChange={(e) => setName(e.target.value)} required maxLength={60} />
      </div>
      <CiaPick value={cia} disabled={busy} criteria={criteria} onChange={setCia} />
      {children}
      {error && <p className="role__error" role="alert">{error}</p>}
      <div className="side-card__actions">
        <Link className="btn" href={closeHref} scroll={false} data-leave-ok>{ko.cancel}</Link>
        <button type="submit" className="btn btn--primary" disabled={busy}>{ko.add}</button>
      </div>
    </form>
  )
}
