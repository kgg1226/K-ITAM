'use client'

// 로그인 계정 목록의 창 셋(03-flows 4 · 22) — 계정 생성 · 최고 관리자 이관 · 최고 관리자 해제.
// 네이티브 `<dialog>` 를 `showModal()` 로 연다(Modern Web Guidance `dialog` — 바탕 막기 · 초점 · Esc 는 브라우저가 한다).

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AfterTransfer } from '@/core/domain/auth/login-list'
import { loginAccountText as t, adminText } from '@/core/locales/ko'
import { TempPassword, sendAdmin } from './admin-parts'
import { PersonPick, type PickPerson } from './person-pick'

const REASON_MAX = 200
/** 임시 비밀번호가 보이는 동안 Esc 로 창을 닫지 못하게 한다 — 닫으면 다시 볼 수 없다. 아직 이 속성을 모르는 브라우저는 `onCancel` 이 막는다 */
const holdOpen = (on: boolean) => (on ? ({ closedby: 'none' } as object) : {})

/**
 * 계정 생성 — 임직원을 선택하면 로그인 계정을 만든다(03-flows 22). 임직원 칸은 검색형 한 사람 칸(13-362) — 이 칸만 후보 둘째 줄에
 * "조직 · 이메일" 이 보이고 이메일로도 찾으며, 이미 계정이 있는 사람은 "계정 있음" 태그로 선택할 수 없다(13-367 ①).
 * 만든 뒤에는 그 사람의 권한 화면으로 간다.
 */
export function CreateAccount({ base, companyLogin = false }: {
  /** 로그인 계정 목록의 주소(언어 포함) */
  base: string
  /** 회사 계정이 켜진 설치처 — 비밀번호 없이 계정만 만들고 바로 권한 화면으로 간다(13-282 ③) */
  companyLogin?: boolean
}) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  /** 창을 열 때마다 바꿔 사람 선택 칸을 비운다 — 칸이 선택한 사람을 스스로 들고 있다 */
  const [round, setRound] = useState(0)
  const [person, setPerson] = useState<PickPerson | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [made, setMade] = useState<{ userId: string; tempPassword: string | null } | null>(null)

  function open() {
    setPerson(null); setError(''); setMade(null); setRound((n) => n + 1)
    ref.current?.showModal()
  }

  async function create(e: React.FormEvent) {
    e.preventDefault()
    if (!person) { setError(t.createMissing); return }
    setBusy(true); setError('')
    const r = await sendAdmin('/api/admin/accounts', 'POST', { personId: person.id })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    const out = r.json as { userId: string; tempPassword: string | null; companyLogin?: boolean }
    // 회사 계정 — 전달할 비밀번호가 없다. 권한 그룹을 미리 배정하도록 그 사람의 권한 화면으로 바로 간다
    if (out.companyLogin) return leave(out.userId)
    setMade(out)
  }

  function leave(userId: string) {
    ref.current?.close()
    router.push(`${base}?user=${encodeURIComponent(userId)}`)
  }

  return (
    <>
      <button type="button" className="btn btn--primary" aria-haspopup="dialog" onClick={open}>{t.create}</button>
      <dialog
        ref={ref} className="log-review__dialog admin__dialog admin__grant" aria-labelledby={`${id}-dlg`}
        {...holdOpen(made !== null)} onCancel={(e) => { if (made) e.preventDefault() }}
      >
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{t.create}</h2>
        {made ? (
          <TempPassword value={made.tempPassword} onClose={() => leave(made.userId)} />
        ) : (
          <form onSubmit={create} className="log-review__form" noValidate>
            <div className="log-review__field">
              <label htmlFor="grant-person">{t.createPick}</label>
              <PersonPick
                key={round} id="grant-person" source="/api/admin/accounts?pick=grant" label={t.createPick}
                value={person} onChange={(p) => { setPerson(p); setError('') }} blockedTag={t.hasAccount} searchLabel={t.pickSearch}
                describedBy={`${id}-help`}
              />
            </div>
            <p id={`${id}-help`} className="form-help">{companyLogin ? t.createHelpCompany : t.createHelp}</p>
            {error && <p className="field-error" role="alert">{error}</p>}
            <div className="log-review__actions">
              <button type="button" className="btn" onClick={() => ref.current?.close()}>{adminText.cancel}</button>
              <button type="submit" className="btn btn--primary" disabled={busy}>{t.createDo}</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}

/** 변경 사유 칸 — 이관 · 해제 창이 함께 쓴다. 권한 변경 기록에 그대로 남는다 */
function ReasonField({ id, value, onChange, placeholder }: { id: string; value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <label className="log-review__field" htmlFor={id}>
      <span>{adminText.reason} <small className="admin__field-tail">{adminText.reasonKeep}</small></span>
      <textarea id={id} rows={2} required maxLength={REASON_MAX} value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </label>
  )
}

const keyOf = (a: AfterTransfer) => (a.kind === 'GROUP' ? a.groupId : a.kind)

/**
 * 최고 관리자 이관 — 새 최고 관리자 · 이관한 뒤 내 권한 · 사유를 창 하나에서 정한다(03-flows 4 · 22).
 * 내 계정이 임직원과 연결되지 않았으면 권한 칸이 없다 — 이관하면 로그인이 차단되기 때문이다.
 */
export function TransferSuperadmin({ loginHref, groups, initial, locks }: {
  loginHref: string
  groups: { id: string; name: string }[]
  /** 처음 선택해 두는 내 권한(`defaultAfterTransfer`) */
  initial: AfterTransfer
  /** 이관하면 로그인이 차단되는 계정(`lockedByTransfer`) */
  locks: { mine: boolean; others: number }
}) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [round, setRound] = useState(0)
  const [to, setTo] = useState<PickPerson | null>(null)
  const [mine, setMine] = useState(keyOf(initial))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState<{ signedOut: boolean; tempPassword: string } | null>(null)
  const options = [
    ...groups.map((g) => ({ value: g.id, label: g.name })),
    { value: 'KEEP', label: t.keepSuper },
    { value: 'NONE', label: t.noPerms },
  ]

  function open() {
    setTo(null); setMine(keyOf(initial)); setReason(''); setError(''); setDone(null); setRound((n) => n + 1)
    ref.current?.showModal()
  }

  function finish(signedOut: boolean) {
    ref.current?.close()
    // 내 세션이 끊겼다 — 화면 전환 대신 새로 열어 남은 화면 상태까지 비운다
    if (signedOut) window.location.assign(loginHref)
    else router.refresh()
  }

  async function transfer(e: React.FormEvent) {
    e.preventDefault()
    if (!to) { setError(t.transferMissing); return }
    if (!reason.trim()) { setError(t.reasonMissing); return }
    setBusy(true); setError('')
    const after: AfterTransfer = mine === 'KEEP' || mine === 'NONE' ? { kind: mine } : { kind: 'GROUP', groupId: mine }
    const r = await sendAdmin('/api/admin/superadmin', 'POST', { toUserId: to.id, mine: after, reason })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    const out = r.json as { signedOut: boolean; tempPassword: string | null }
    if (out.tempPassword) setDone({ signedOut: out.signedOut, tempPassword: out.tempPassword })
    else finish(out.signedOut)
  }

  return (
    <>
      <button type="button" className="btn btn--sm" aria-haspopup="dialog" onClick={open}>{t.transfer}</button>
      <dialog
        ref={ref} className="log-review__dialog admin__dialog admin__transfer" aria-labelledby={`${id}-dlg`}
        {...holdOpen(done !== null)} onCancel={(e) => { if (done) e.preventDefault() }}
      >
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{t.transferTitle}</h2>
        {done ? (
          <TempPassword value={done.tempPassword} onClose={() => finish(done.signedOut)} />
        ) : (
          <form onSubmit={transfer} className="log-review__form" noValidate>
            <div className="log-review__field">
              <label htmlFor={`${id}-to`}>{t.transferTo}</label>
              <PersonPick
                key={round} id={`${id}-to`} describedBy={`${id}-to-sub`} source="/api/admin/superadmin?pick=transfer" label={t.transferTo}
                value={to} onChange={(p) => { setTo(p); setError('') }} blockedTag={adminText.beforeFirstLogin} searchLabel={t.pickSearch}
              />
              {/* 같은 이름의 다른 사람에게 이관하지 않게 선택한 사람의 조직 · 이메일을 보인다 */}
              <small id={`${id}-to-sub`} className="admin__field-tail">{to?.orgName ?? t.transferToHelp}</small>
            </div>
            {!locks.mine && (options.length <= 5 ? (
              <fieldset className="log-review__seg-box">
                <legend>{t.transferMine}</legend>
                <div className="plan-form__radios">
                  {options.map((o) => (
                    <label key={o.value} className="plan-form__radio">
                      <input type="radio" name={`${id}-mine`} value={o.value} checked={mine === o.value} onChange={() => setMine(o.value)} />
                      {o.label}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : (
              <label className="log-review__field">
                <span>{t.transferMine}</span>
                <select className="input" value={mine} onChange={(e) => setMine(e.target.value)}>
                  {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
                </select>
              </label>
            ))}
            <ReasonField id={`${id}-reason`} value={reason} onChange={(v) => { setReason(v); setError('') }} placeholder={t.transferPlaceholder} />
            {/* 이관한 뒤 일어나는 일 — 선택에 따라 바뀌므로 화면 읽기 프로그램도 읽는다 */}
            <div role="status" className="admin__after">
              {locks.mine ? <p className="field-warn">{t.mineLocked}</p> : mine !== 'KEEP' && <p className="field-warn">{t.mineLeaves}</p>}
              {locks.others > 0 && <p className="field-warn">{t.othersLocked(locks.others)}</p>}
            </div>
            {error && <p className="field-error" role="alert">{error}</p>}
            <div className="log-review__actions">
              <button type="button" className="btn" onClick={() => ref.current?.close()}>{adminText.cancel}</button>
              <button type="submit" className="btn btn--danger" disabled={busy}>{t.transfer}</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}

/** 최고 관리자 해제 — 다른 최고 관리자 줄 끝. 해제한 뒤 남는 권한을 함께 보인다 */
export function ReleaseSuperadmin({ userId, name, email, after }: {
  userId: string
  name: string
  email: string
  /** 해제한 뒤 남는 권한 — 권한 그룹 이름들. 없으면 빈 목록 */
  after: string[]
}) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function open() {
    setReason(''); setError('')
    ref.current?.showModal()
  }

  async function release(e: React.FormEvent) {
    e.preventDefault()
    if (!reason.trim()) { setError(t.reasonMissing); return }
    setBusy(true); setError('')
    const r = await sendAdmin('/api/admin/superadmin', 'DELETE', { userId, reason })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    ref.current?.close()
    router.refresh()
  }

  return (
    <>
      <button type="button" className="btn btn--sm" aria-haspopup="dialog" aria-label={t.releaseOf(name, email)} onClick={open}>{t.release}</button>
      <dialog ref={ref} className="log-review__dialog admin__dialog admin__release" aria-labelledby={`${id}-dlg`}>
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{t.releaseTitle}</h2>
        <form onSubmit={release} className="log-review__form" noValidate>
          <dl className="admin__facts">
            <div><dt>{t.releaseWho}</dt><dd>{name} <span className="mono">{email}</span></dd></div>
            <div><dt>{t.releaseAfter}</dt><dd>{after.length > 0 ? after.join(' · ') : adminText.noGroup}</dd></div>
          </dl>
          <ReasonField id={`${id}-reason`} value={reason} onChange={(v) => { setReason(v); setError('') }} placeholder={t.releasePlaceholder} />
          <p className="form-help">{t.releaseHelp}</p>
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{adminText.cancel}</button>
            <button type="submit" className="btn btn--danger" disabled={busy}>{t.release}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
