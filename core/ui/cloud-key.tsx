'use client'

// 외부 연동 "AWS 읽기 연결" 줄의 ⋯ [접근 키 입력] / [키 변경] · [키 삭제](screens 외부 연동, 03-decisions 13-342 · 리뷰 R-288).
// 창은 13-241 모달 조각(네이티브 dialog). [저장]이 먼저 연결을 확인한다 — 모두 실패면 저장하지 않고 붉은 한 줄,
// 일부 권한만 없으면 저장하고 빠진 권한을 주황 한 줄, 성공하면 청록 한 줄(줄에는 남기지 않음).
// 비밀 접근 키는 가린 입력 · 입력하는 동안만 보기 버튼 · 저장 뒤 다시 볼 수 없다(붙여넣기 · 자동 완성은 막지 않음).

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { cloudText as c, loginText } from '@/core/locales/ko'
import { MoreMenu } from './more-menu'

const API = '/api/settings/cloud-key'

export function CloudKeyMenu({ saved, canSeal }: {
  /** 저장한 키가 있는가 — 있으면 [키 변경] · [키 삭제] */
  saved: boolean
  /** 서버에 암호화 키가 있는가 — 없으면 [접근 키 입력] 비활성 · 이유는 title */
  canSeal: boolean
}) {
  const router = useRouter()
  const id = useId()
  const saveRef = useRef<HTMLDialogElement>(null)
  const delRef = useRef<HTMLDialogElement>(null)
  const [keyId, setKeyId] = useState('')
  const [secret, setSecret] = useState('')
  const [show, setShow] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [warn, setWarn] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  function reset() {
    setKeyId(''); setSecret(''); setShow(false); setReason(''); setError(''); setWarn(''); setDone(false)
  }
  function openSave() { reset(); saveRef.current?.showModal() }
  function openDelete() { reset(); delRef.current?.showModal() }
  function close(ref: React.RefObject<HTMLDialogElement | null>) {
    ref.current?.close()
    // 저장했으면 줄(····AB12 · 날짜)을 새로 그린다. 비밀값은 상태에서 지운다
    reset()
    router.refresh()
  }

  async function send(method: 'PUT' | 'DELETE', body: unknown): Promise<Response | null> {
    setBusy(true); setError(''); setWarn('')
    try {
      return await fetch(API, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    } catch {
      setError(c.keyUnknown)
      return null
    } finally {
      setBusy(false)
    }
  }
  async function failOf(res: Response) {
    const j = await res.json().catch(() => ({})) as { message?: string }
    setError(j.message ?? c.keyUnknown)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!reason.trim()) { setError(c.keyReasonMissing); return }
    const res = await send('PUT', { accessKeyId: keyId, secretAccessKey: secret, reason })
    if (!res) return
    if (!res.ok) { await failOf(res); return }
    const r = await res.json() as { key: string; missing: string[] }
    // 저장됨 — 비밀값은 바로 지운다. 결과 한 줄은 창 안에만
    setSecret(''); setShow(false); setDone(true)
    if (r.missing.length > 0) setWarn(c.keyPartial(r.missing.join(' · ')))
  }

  async function remove(e: React.FormEvent) {
    e.preventDefault()
    if (!reason.trim()) { setError(c.keyReasonMissing); return }
    const res = await send('DELETE', { reason })
    if (!res) return
    if (!res.ok) { await failOf(res); return }
    close(delRef)
  }

  const items = saved
    ? [{ label: c.keyChange, onSelect: openSave }, { label: c.keyDelete, danger: true, onSelect: openDelete }]
    : [{ label: c.keyAdd, onSelect: openSave, disabled: !canSeal }]

  return (
    <>
      <span title={!saved && !canSeal ? c.keyNoSeal : undefined}>
        <MoreMenu items={items} label={c.keyMenu} buttonClass="btn btn--sm more__btn" />
      </span>

      <dialog ref={saveRef} className="log-review__dialog" aria-labelledby={`${id}-st`} onClose={() => { if (done) close(saveRef) }}>
        <h2 id={`${id}-st`} className="log-review__dialog-title">{saved ? c.keyChangeTitle : c.keyAddTitle}</h2>
        <form onSubmit={save} className="log-review__form" noValidate>
          <label className="log-review__field" htmlFor={`${id}-kid`}>
            {c.keyId}
            <input id={`${id}-kid`} className="input tnum" value={keyId} required autoFocus spellCheck={false}
              autoComplete="off" autoCapitalize="characters" disabled={done}
              onChange={(e) => { setKeyId(e.target.value); if (error) setError('') }} />
          </label>
          <label className="log-review__field" htmlFor={`${id}-sec`}>
            {c.keySecret}
            <span className="login__pw">
              <input id={`${id}-sec`} className="input tnum" type={show ? 'text' : 'password'} value={secret} required
                autoComplete="new-password" spellCheck={false} disabled={done} aria-describedby={`${id}-warn`}
                onChange={(e) => { setSecret(e.target.value); if (!e.target.value) setShow(false); if (error) setError('') }} />
              {secret && (
                <button type="button" className="login__show" aria-pressed={show} aria-label={c.keyShow}
                  aria-controls={`${id}-sec`} onClick={() => setShow((v) => !v)}>
                  {show ? loginText.hide : loginText.show}
                </button>
              )}
            </span>
            <span id={`${id}-warn`} hidden>{c.keyShowWarn}</span>
          </label>
          <label className="log-review__field" htmlFor={`${id}-why`}>
            {c.keyReason}
            <textarea id={`${id}-why`} rows={2} maxLength={200} value={reason} required disabled={done}
              aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => { setReason(e.target.value); if (error) setError('') }} />
          </label>
          {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
          {done && !warn && <p role="status" className="field-done">{c.keyOk}</p>}
          {done && warn && <p role="status" className="field-warn">{warn}</p>}
          <div className="log-review__actions">
            {done ? (
              <button type="button" className="btn btn--primary" onClick={() => close(saveRef)}>{c.keyClose}</button>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => { saveRef.current?.close(); reset() }}>{c.keyCancel}</button>
                <button type="submit" className="btn btn--primary" disabled={busy}>{c.keySave}</button>
              </>
            )}
          </div>
        </form>
      </dialog>

      <dialog ref={delRef} className="log-review__dialog" aria-labelledby={`${id}-dt`}>
        <h2 id={`${id}-dt`} className="log-review__dialog-title">{c.keyDeleteTitle}</h2>
        <p className="field-warn">{c.keyDeleteLine}</p>
        <form onSubmit={remove} className="log-review__form" noValidate>
          <label className="log-review__field" htmlFor={`${id}-dwhy`}>
            {c.keyReason}
            <textarea id={`${id}-dwhy`} rows={2} maxLength={200} value={reason} required autoFocus
              aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-derr` : undefined}
              onChange={(e) => { setReason(e.target.value); if (error) setError('') }} />
          </label>
          {error && <p id={`${id}-derr`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => { delRef.current?.close(); reset() }}>{c.keyCancel}</button>
            <button type="submit" className="btn btn--danger" disabled={busy}>{c.keyDeleteDo}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
