'use client'

// 로그인 계정 목록의 창 넷(03-flows 4 · 22) — 계정 생성 · 최고 관리자 이관 · 최고 관리자 해제 · 계정 삭제.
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

/** 변경 사유 칸 — 이관 · 해제 · 삭제 창이 함께 쓴다. 권한 변경 기록에 그대로 남는다 */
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
 */
export function TransferSuperadmin({ loginHref, groups, initial }: {
  loginHref: string
  groups: { id: string; name: string }[]
  /** 처음 선택해 두는 내 권한(`defaultAfterTransfer`) */
  initial: AfterTransfer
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
            {options.length <= 5 ? (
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
            )}
            <ReasonField id={`${id}-reason`} value={reason} onChange={(v) => { setReason(v); setError('') }} placeholder={t.transferPlaceholder} />
            {/* 이관한 뒤 일어나는 일 — 선택에 따라 바뀌므로 화면 읽기 프로그램도 읽는다 */}
            <div role="status" className="admin__after">
              {mine !== 'KEEP' && <p className="field-warn">{t.mineLeaves}</p>}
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

/**
 * 줄 끝 버튼 하나와 사유를 받는 확인 창 — 해제 · 삭제가 함께 쓴다. 줄의 버튼은 회색이고 붉은 버튼은 창 안의 것 하나다.
 * 창 안의 내용은 대상 계정 · 사실 한 줄 · 사유 · 설명 한 줄 순이다
 */
function ReasonDialog({ url, userId, name, email, fact, words }: {
  /** `DELETE` 로 보낼 api */
  url: string
  userId: string
  name: string
  email: string
  /** 대상 계정 아래의 한 줄 — 이름과 값 */
  fact: { label: string; value: string }
  words: { action: string; actionOf: string; title: string; placeholder: string; help: string }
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

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!reason.trim()) { setError(t.reasonMissing); return }
    setBusy(true); setError('')
    const r = await sendAdmin(url, 'DELETE', { userId, reason })
    setBusy(false)
    if (!r.ok) return setError(r.message)
    ref.current?.close()
    router.refresh()
  }

  return (
    <>
      <button type="button" className="btn btn--sm" aria-haspopup="dialog" aria-label={words.actionOf} onClick={open}>{words.action}</button>
      <dialog ref={ref} className="log-review__dialog admin__dialog admin__release" aria-labelledby={`${id}-dlg`}>
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{words.title}</h2>
        <form onSubmit={submit} className="log-review__form" noValidate>
          <dl className="admin__facts">
            <div><dt>{t.targetAccount}</dt><dd>{name} <span className="mono">{email}</span></dd></div>
            <div><dt>{fact.label}</dt><dd>{fact.value}</dd></div>
          </dl>
          <ReasonField id={`${id}-reason`} value={reason} onChange={(v) => { setReason(v); setError('') }} placeholder={words.placeholder} />
          <p className="form-help">{words.help}</p>
          {error && <p className="field-error" role="alert">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{adminText.cancel}</button>
            <button type="submit" className="btn btn--danger" disabled={busy}>{words.action}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}

const permsText = (tags: string[]) => (tags.length > 0 ? tags.join(' · ') : adminText.noGroup)

/** 최고 관리자 해제 — 다른 최고 관리자 줄 끝. `after` 는 해제한 뒤 남는 권한 그룹 이름들 */
export function ReleaseSuperadmin({ userId, name, email, after }: { userId: string; name: string; email: string; after: string[] }) {
  return (
    <ReasonDialog
      url="/api/admin/superadmin" userId={userId} name={name} email={email} fact={{ label: t.releaseAfter, value: permsText(after) }}
      words={{ action: t.release, actionOf: t.releaseOf(name, email), title: t.releaseTitle, placeholder: t.releasePlaceholder, help: t.releaseHelp }}
    />
  )
}

/** 계정 삭제 — 본인을 제외한 모든 줄 끝(03-flows 22 "계정 삭제"). `perms` 는 지금 권한 */
export function DeleteAccount({ userId, name, email, perms }: { userId: string; name: string; email: string; perms: string[] }) {
  return (
    <ReasonDialog
      url="/api/admin/accounts" userId={userId} name={name} email={email} fact={{ label: t.deleteNow, value: permsText(perms) }}
      words={{ action: t.delete, actionOf: t.deleteOf(name, email), title: t.deleteTitle, placeholder: t.releasePlaceholder, help: t.deleteHelp }}
    />
  )
}
