'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DateInput } from '@/core/ui/date-input'
import { showDate } from '@/core/ui/date'
import { kstToday } from '@/core/domain/day'
import type { PersonDetailDto } from '../dto'
import { ko } from '../locales/ko'
import { defaultRetainUntil, earliestRetainDay, keepEditOpen, regradeOutcome, REVERT_REASON_MAX } from '../rules'
import { originTitle } from './origin'
import { FormGuard } from '@/core/ui/leave-guard'

type Opt = { id: string; name: string; depth?: number }

/** 머리의 주 버튼 · 더 보기가 여는 칸(주소 `?edit=1` · `?do=`). 서버 화면이 고른 것 하나만 그린다. */
export type PersonActionKind = 'edit' | 'on-leave' | 'active' | 'leave' | 'revert' | 'dispose'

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

/** 아직 새 직무 등급을 받지 못한 보유 자산 수(`GET /api/directory/people?pending=`). 읽지 못하면 0 — 줄을 띄우지 않는다 */
async function pendingOf(personId: string): Promise<number> {
  const res = await fetch(`/api/directory/people?pending=${personId}`)
  if (!res.ok) return 0
  return ((await res.json().catch(() => ({}))) as { affected?: number }).affected ?? 0
}

/**
 * "n건이 아직 바뀌지 않았습니다. [남은 건 이어 갱신]" 줄(03-decisions 13-158). 직무를 바꿔 보유 자산 등급을 100건씩 고치다 버전 충돌로
 * 건너뛴 자산이 남았을 때 — 정보 수정 저장 직후와 상세를 열 때 모두 보인다(03-flows 166 "끊기면 재실행으로 이어간다").
 * 단추는 남은 것만 다시 고치고(`POST …/regrade`), 끝나면 남은 수를 다시 읽는다 — 직무 화면(`role-editor.tsx`)과 같은 꼴.
 * 보일지는 부르는 쪽이 `showRegradeLine`(수정 권한 · 남은 수)으로 정한다.
 */
export function RegradeLine({ personId, count }: { personId: string; count: number }) {
  const router = useRouter()
  const [pending, setPending] = useState(count)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  async function go() {
    setBusy(true); setError(''); setNotice('')
    const out = await call(`/api/directory/people/${personId}/regrade`, 'POST')
    if (!out.ok) { setBusy(false); setError(out.message); return }
    setNotice(`${regradeOutcome(out.data).regraded}${ko.regraded}`)
    setPending(await pendingOf(personId))
    setBusy(false)
    router.refresh()
  }

  if (pending <= 0 && !notice && !error) return null
  return (
    <div className="person-regrade">
      {pending > 0 && (
        <p className="person-action__warn" role="alert">
          {pending}{ko.pendingLeft}{' '}
          <button type="button" className="btn" disabled={busy} onClick={go}>{ko.pendingGo}</button>
        </p>
      )}
      {notice && <p className="person-action__notice" role="status">{notice}</p>}
      {error && <p className="people__error" role="alert">{error}</p>}
    </div>
  )
}

/**
 * 임직원 상세 머리 아래의 칸 하나(03-decisions ⑩ S-2, 정본 Ex06, U-12f). 사람 정보를 고치는 곳은 여기 하나다(13-156) —
 * 정보 수정(이름 · 조직 · 직무 — 직무를 바꾸면 함께 바뀔 자산 수를 먼저 보이고 한 번 더 누른다), 휴직 · 재직 복귀, 퇴사 처리(파기 예정일),
 * 퇴사 되돌리기(사유), 파기(한 번 더). 권한은 서버가 판단해 링크를 그리지 않고, api 가 다시 막는다.
 *
 * 저장하면 칸을 닫고 머리로 돌아간다(`base`). 직무 변경으로 자산 등급이 바뀌었거나 건너뛴 자산이 남았으면 건수 · "남은 건 이어 갱신" 줄을
 * 남긴 채 칸을 둔다(13-158). 상세를 열 때 이미 남은 건이 있으면 그 수(`pending`)를 받아 같은 줄을 처음부터 보인다.
 */
export function PersonAction({ kind, person, orgs, roles, places = [], base, pending: pendingAtOpen = 0, blocking = 0 }: {
  kind: PersonActionKind
  person: PersonDetailDto
  orgs: Opt[]
  /** 직무가 보이지 않는 사람에게는 비어 온다 — 직무 칸을 그리지 않는다 */
  roles: Opt[]
  /** 근무지 고르기(13-257) — 칸이 없는 사람에게는 비어 온다 */
  places?: Opt[]
  base: string
  /** 정보 수정 칸 — 상세를 열 때 이미 남은 이어 갱신 건수(수정 권한이 있을 때만 서버가 센다, 13-158) */
  pending?: number
  /**
   * 퇴사 칸 — 퇴사를 막는 자산 수(사용 중 · 수리 중, 13-155). 0 이 아니면 "퇴사 확정" 을 끄고 까닭을 단추 아래에 둔다(13-161 · 리뷰 R-68).
   * 정리 상자에서 하나 처리하면 서버가 다시 센 값으로 다시 그린다. 서버는 퇴사 처리 때 같은 셈을 다시 한다
   */
  blocking?: number
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [name, setName] = useState(person.name)
  const [orgId, setOrgId] = useState(person.orgId ?? '')
  const [personTitle, setPersonTitle] = useState(person.title ?? '')
  const [roleId, setRoleId] = useState(person.job?.id ?? '')
  const [placeId, setPlaceId] = useState(person.workLocation?.id ?? '')
  const showPlace = person.workLocation !== undefined
  // 고용 형태(03-flows 39 · 리뷰 R-254) — 외부 인력이면 소속 업체 · 종료 예정일 칸
  const [employment, setEmployment] = useState(person.employment)
  const [vendor, setVendor] = useState(person.vendor ?? '')
  const [endsOn, setEndsOn] = useState(person.endsOn ?? '')
  // 보안 서약(03-flows 34 "서약 입력", 리뷰 R-238) — `directory` 수정일 때만 칸이 있다. 넣으면 새 서약 줄 하나(앞 줄은 남는다)
  const showPledge = person.security !== undefined
  // 가장 늦은 서약 줄이 자동 수집이면 입력 칸 대신 그 날짜 글자(03-flows 34 "출처 표시" · 13-290 ③ · 리뷰 R-244)
  const syncedPledge = person.security?.pledge?.origin.source === 'SYNC' ? person.security.pledge : null
  const [pledgeDay, setPledgeDay] = useState('')
  const [pledgeFile, setPledgeFile] = useState<File | null>(null)
  const [pledgeKey, setPledgeKey] = useState(0)
  const [confirmRole, setConfirmRole] = useState<number | null>(null)
  // 퇴사 칸은 파기 예정일을 오늘(한국 날짜) + 보유기간으로 채워 연다 — 서버 기본값과 같은 함수 · 같은 값(03-decisions 13-172 ②)
  const [today] = useState(() => kstToday())
  const [retainUntil, setRetainUntil] = useState(() => defaultRetainUntil(today))
  const [reason, setReason] = useState('')
  // 남은 이어 갱신 건수 · 저장 횟수 — 저장할 때마다 줄을 새로 그려 새 건수로 시작한다
  const [pending, setPending] = useState(pendingAtOpen)
  const [saves, setSaves] = useState(0)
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
    // 직무를 바꾸면 보유 자산 등급이 함께 바뀐다 — 건수를 먼저 보이고 한 번 더 누르게 한다(직무 화면과 같다)
    if (roleChanged && confirmRole === null) {
      const res = await fetch(`/api/directory/people?impact=${person.id}`)
      const affected = res.ok ? ((await res.json()).affected as number) : 0
      if (affected > 0) { setConfirmRole(affected); return }
    }
    // 서약을 먼저 남긴다 — 남으면 칸을 비워, 아래 저장이 틀려 다시 눌러도 같은 서약이 두 번 남지 않는다
    if (showPledge && !syncedPledge && (pledgeDay || pledgeFile)) {
      // 서약서만 고르고 서약일이 비면 보내지 않고 서약일 칸으로 초점을 옮긴다(Modern Web Guidance `forms`)
      if (!pledgeDay) { setError(ko.pledgeNeedDay); document.getElementById('person-edit-pledge-day')?.focus(); return }
      if (!(await savePledge())) return
    }
    const body: Record<string, unknown> = { version: person.version }
    if (name.trim() !== person.name) body.name = name
    if ((person.orgId ?? '') !== orgId) body.orgId = orgId || null
    if ((person.title ?? '') !== personTitle.trim()) body.title = personTitle.trim() || null
    if (roleChanged) body.jobRoleId = roleId || null
    if (showPlace && (person.workLocation?.id ?? '') !== placeId) body.workLocationId = placeId || null
    // 임직원으로 바꾸면 고용 형태만 — 업체 · 종료일은 서버가 비운다(03-flows 39 "저장 규칙")
    if (employment !== person.employment) body.employment = employment
    if (employment === 'EXTERNAL') {
      if ((person.vendor ?? '') !== vendor.trim()) body.vendor = vendor.trim() || null
      if ((person.endsOn ?? '') !== endsOn) body.endsOn = endsOn || null
    }
    if (Object.keys(body).length === 1) { done(); return }
    const out = await run(`/api/directory/people/${person.id}`, 'PATCH', body)
    setConfirmRole(null)
    if (!out) return
    // 바꾼 건수만 보고 건너뛴 건을 버리지 않는다 — 남았으면 남은 수를 다시 읽어 이어 갱신 줄을 띄운다(13-158)
    const { regraded, checkPending } = regradeOutcome(out)
    const left = checkPending ? await pendingOf(person.id) : 0
    if (keepEditOpen(regraded, left)) {
      setNotice(regraded > 0 ? `${ko.personSaved} ${regraded}${ko.regraded}` : ko.personSaved)
      setPending(left)
      setSaves((n) => n + 1)
      router.refresh()
      return
    }
    done()
  }

  /** 서약 줄 하나 — multipart(서약일 · 서약서). 파일은 고르지 않아도 된다 */
  async function savePledge(): Promise<boolean> {
    setBusy(true); setError(''); setNotice('')
    const form = new FormData()
    form.set('signedOn', pledgeDay)
    if (pledgeFile) form.set('file', pledgeFile)
    const res = await fetch(`/api/directory/people/${person.id}/pledges`, { method: 'POST', body: form }).catch(() => null)
    setBusy(false)
    if (!res || !res.ok) {
      const j = res ? await res.json().catch(() => ({ message: ko.failed })) : { message: ko.failed }
      setError(j.message ?? ko.failed)
      return false
    }
    setPledgeDay(''); setPledgeFile(null); setPledgeKey((n) => n + 1)
    return true
  }

  async function status(to: 'ACTIVE' | 'ON_LEAVE' | 'LEFT') {
    const out = await run(`/api/directory/people/${person.id}`, 'PATCH', {
      // 칸을 비우면 보내지 않는다 — 서버가 같은 기본값(오늘 + 보유기간)을 정한다
      version: person.version, status: to, ...(to === 'LEFT' && retainUntil ? { retainUntil } : {}),
    })
    if (out) done()
  }

  /**
   * 퇴사 확정. 날짜 칸이 받지 않은 글자(내일보다 이른 날 · 읽을 수 없는 날)가 남아 있으면 보내지 않고 그 칸의 문장을 단추 위에 보인 뒤
   * 칸으로 초점을 옮긴다 — 칸이 받은 앞 값을 대신 보내지 않는다. 서버도 같은 규칙으로 400 을 낸다(Modern Web Guidance `forms`)
   */
  function leave() {
    if (leaveBlocked) return
    const field = document.getElementById('person-retain') as HTMLInputElement | null
    if (field && !field.checkValidity()) {
      setError(field.validationMessage)
      field.focus()
      return
    }
    void status('LEFT')
  }

  async function post(path: string, body: Record<string, unknown>) {
    if (await run(`/api/directory/people/${person.id}/${path}`, 'POST', { version: person.version, ...body })) done()
  }

  const title = {
    edit: ko.personEditTitle, 'on-leave': ko.personToLeave, active: ko.personToActive,
    leave: ko.markLeft, revert: ko.revertLeft, dispose: ko.dispose,
  }[kind]
  const danger = kind === 'leave' || kind === 'dispose'
  // 회수 접수하지 않은 자산이 남으면 "퇴사 확정" 을 끈다 — `aria-disabled` 로 두어 단추에 닿을 수 있고 까닭(`aria-describedby`)을 읽는다
  // (Modern Web Guidance `accessibility` — `disabled` 는 초점 순서에서 빠진다). 누름은 아래에서 막는다
  const leaveBlocked = blocking > 0

  return (
    <section className={`side-card person-action${danger ? ' is-danger' : ''}`} aria-labelledby="person-action-title">
      <div className="side-card__head">
        <h2 id="person-action-title">{title}</h2>
        <Link className="side-card__close" href={base} scroll={false} data-leave-ok aria-label={ko.personActionClose}>×</Link>
      </div>

      {kind === 'edit' && (
        <form className="person-action__form" onSubmit={saveEdit} aria-labelledby="person-action-title">
          <FormGuard />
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
          {showPlace && (
            <div>
              {/* 근무지(screens "접속 위치", 03-flows 30) — 숨긴 근무지를 이미 고른 사람은 그 값이 목록 맨 앞에 남는다 */}
              <label htmlFor="person-edit-place">{ko.colWorkLocation}</label>
              <select id="person-edit-place" value={placeId} onChange={(e) => setPlaceId(e.target.value)}>
                <option value="">—</option>
                {person.workLocation && !places.some((o) => o.id === person.workLocation!.id) && (
                  <option value={person.workLocation.id}>{person.workLocation.name}</option>
                )}
                {places.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}
              </select>
            </div>
          )}
          <div>
            <label htmlFor="person-edit-employment">{ko.employmentLabel}</label>
            <select id="person-edit-employment" value={employment} onChange={(e) => setEmployment(e.target.value as typeof employment)}>
              <option value="EMPLOYEE">{ko.employment.EMPLOYEE}</option>
              <option value="EXTERNAL">{ko.employment.EXTERNAL}</option>
            </select>
          </div>
          {employment === 'EXTERNAL' && (
            <>
              <div>
                <label htmlFor="person-edit-vendor">{ko.vendorLabel}</label>
                <input id="person-edit-vendor" value={vendor} maxLength={60} autoComplete="organization" onChange={(e) => setVendor(e.target.value)} />
              </div>
              <div>
                <label htmlFor="person-edit-ends">{ko.endsLabel}</label>
                <DateInput id="person-edit-ends" value={endsOn} onChange={setEndsOn} />
              </div>
            </>
          )}
          {showPledge && syncedPledge && (
            <div>
              <span className="person-action__synced-label" id="person-edit-pledge-synced">{ko.pledgeLabel}</span>
              <p className="person-action__synced" aria-labelledby="person-edit-pledge-synced" title={originTitle(syncedPledge.origin)}>{showDate(syncedPledge.day)}</p>
            </div>
          )}
          {showPledge && !syncedPledge && (
            <>
              <div>
                {/* 보안 서약(03-flows 34) — 서약일과 서약서 파일. 비워 두면 서약 줄을 남기지 않는다 */}
                <label htmlFor="person-edit-pledge-day">{ko.pledgeLabel} · {ko.pledgeDay}</label>
                <DateInput key={`d${pledgeKey}`} id="person-edit-pledge-day" value={pledgeDay} onChange={(v) => { setPledgeDay(v); setError('') }} />
              </div>
              <div>
                <label htmlFor="person-edit-pledge-file">{ko.pledgeLabel} · {ko.pledgeFile}</label>
                {/* 10MB 를 넘으면 서버가 "10MB 까지 받습니다." 로 거절한다 — 칸 아래 안내 글은 두지 않는다(design-system "화면 글") */}
                <input key={`f${pledgeKey}`} id="person-edit-pledge-file" type="file" accept=".pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg"
                  onChange={(e) => { setPledgeFile(e.target.files?.[0] ?? null); setError('') }} />
              </div>
            </>
          )}
          {/* 직책 도움말 — 칸 안에 두면 그 칸만 길어져 옆 칸과 줄이 어긋난다. 격자 전체 폭 한 줄 */}
          <p id="person-edit-title-help" className="form-help">{ko.titleHelp}</p>
          {confirmRole !== null && <p className="person-action__warn" role="alert">{confirmRole}{ko.moveConfirm}</p>}
          {notice && <p className="person-action__notice" role="status">{notice}</p>}
          {pending > 0 && <RegradeLine key={saves} personId={person.id} count={pending} />}
          {error && <p className="people__error" role="alert">{error}</p>}
          <div className="side-card__actions">
            <Link className="btn" href={base} scroll={false} data-leave-ok>{ko.cancel}</Link>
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
            <Link className="btn" href={base} scroll={false} data-leave-ok>{ko.cancel}</Link>
            <button type="button" className="btn btn--primary" disabled={busy}
              onClick={() => status(kind === 'on-leave' ? 'ON_LEAVE' : 'ACTIVE')}>{ko.personStatusGo}</button>
          </div>
        </>
      )}

      {kind === 'leave' && (
        <>
          <p className="person-action__warn">{ko.leftWarn}</p>
          <div>
            <label htmlFor="person-retain">{ko.retainLabel}</label>
            <DateInput
              id="person-retain" value={retainUntil} onChange={(v) => { setRetainUntil(v); setError('') }}
              min={earliestRetainDay(today)} minMessage={ko.retainTooEarly} placeholder=""
              aria-describedby={error ? 'person-leave-error' : undefined}
            />
          </div>
          {error && <p id="person-leave-error" className="people__error" role="alert">{error}</p>}
          <div className="side-card__actions">
            <Link className="btn" href={base} scroll={false} data-leave-ok>{ko.cancel}</Link>
            {/* 칸이 비어도 누를 수 있다 — 서버 기본값. 단추를 꺼서 날짜를 막지 않는다(틀린 날은 누른 뒤 문장으로 알린다) */}
            <button
              type="button" className="btn btn--danger" disabled={busy}
              aria-disabled={leaveBlocked || undefined} aria-describedby={leaveBlocked ? 'person-leave-blocked' : undefined}
              onClick={leave}
            >
              {ko.leaveConfirm}
            </button>
          </div>
          {leaveBlocked && <p id="person-leave-blocked" className="person-action__hint">{ko.leaveBlocked}</p>}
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
            <Link className="btn" href={base} scroll={false} data-leave-ok>{ko.cancel}</Link>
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
            <Link className="btn" href={base} scroll={false} data-leave-ok>{ko.cancel}</Link>
            <button type="button" className="btn btn--danger" disabled={busy} onClick={() => post('dispose', {})}>
              {ko.disposeConfirm}
            </button>
          </div>
        </>
      )}
    </section>
  )
}
