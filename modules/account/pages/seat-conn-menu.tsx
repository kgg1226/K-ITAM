'use client'

// 외부 연동 업무 도구 줄의 ⋯ [연결 정보 입력] / [연결 정보 변경] · [연결 정보 삭제](screens 외부 연동, 13-349 ③ · 리뷰 R-293).
// 13-342 ⑤ 입력 창 조각과 같은 꼴(네이티브 dialog). [저장]이 먼저 읽어 본다 — 실패면 저장하지 않고 붉은 한 줄, 일부 권한만 없으면
// 저장하고 빠진 권한을 주황 한 줄, 성공하면 청록 한 줄(줄에는 남기지 않음). 비밀값(서비스 계정 키 · 클라이언트 암호)은 저장 뒤 다시 보이지 않고,
// 창을 닫으면 상태에서 지운다. 변경 사유는 늘 받는다.
// "Microsoft" 줄(13-383 ③ · 리뷰 R-316)은 ⋯ 에 [Intune 다른 앱 등록] / [… 변경] · [… 삭제]를 더한다 — 같은 창 조각, 같은 세 칸.

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MoreMenu } from '@/core/ui/more-menu'
import { ko, SEAT_CONN_FIELDS } from '../locales/ko'
import { seatDeleteLine } from '../rules'

const API = '/api/account/seat-sync/connections'
type Provider = 'GOOGLE' | 'MICROSOFT'
/** 공급자마다 받는 칸(03-flows 41 "연결 정보"). `secret` 은 가린 입력, `json` 은 붙여 넣기 · 파일 선택 */
const FIELDS: Record<Provider, { key: string; kind: 'json' | 'text' | 'email' | 'secret' }[]> = {
  GOOGLE: [{ key: 'serviceAccountKey', kind: 'json' }, { key: 'adminEmail', kind: 'email' }, { key: 'customerId', kind: 'text' }],
  MICROSOFT: [{ key: 'tenantId', kind: 'text' }, { key: 'clientId', kind: 'text' }, { key: 'clientSecret', kind: 'secret' }],
}

export function SeatConnMenu({ provider, label, saved, canSeal, intune = null }: {
  provider: Provider; label: string; saved: boolean; canSeal: boolean
  /** Intune 다른 앱 등록 항목 — Microsoft 연결 정보가 있고 Intune 이 `.env` 를 쓰지 않을 때만(서버가 판단). 없으면 null */
  intune?: { saved: boolean } | null
}) {
  const router = useRouter()
  const id = useId()
  const saveRef = useRef<HTMLDialogElement>(null)
  const delRef = useRef<HTMLDialogElement>(null)
  const [mode, setMode] = useState<'main' | 'intune'>('main')
  const fields = FIELDS[mode === 'intune' ? 'MICROSOFT' : provider]
  const empty = () => Object.fromEntries(FIELDS[provider].map((f) => [f.key, ''])) as Record<string, string>
  const [values, setValues] = useState<Record<string, string>>(empty)
  const [show, setShow] = useState(false)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [warn, setWarn] = useState('')
  const [done, setDone] = useState(false)
  const [busy, setBusy] = useState(false)

  function reset() {
    setValues(empty()); setShow(false); setReason(''); setError(''); setWarn(''); setDone(false)
  }
  function close(ref: React.RefObject<HTMLDialogElement | null>) {
    ref.current?.close()
    reset()
    router.refresh()
  }
  async function send(method: 'PUT' | 'DELETE', body: unknown): Promise<Response | null> {
    setBusy(true); setError(''); setWarn('')
    try {
      return await fetch(API, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    } catch {
      setError(ko.seatConnUnknown)
      return null
    } finally {
      setBusy(false)
    }
  }
  async function failOf(res: Response) {
    const j = await res.json().catch(() => ({})) as { message?: string }
    setError(j.message ?? ko.seatConnUnknown)
  }
  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!reason.trim()) { setError(ko.seatReasonMissing); return }
    const res = await send('PUT', { provider, values, reason, ...(mode === 'intune' ? { part: 'intune' } : {}) })
    if (!res) return
    if (!res.ok) { await failOf(res); return }
    const r = await res.json() as { hint: string; missing?: string[] }
    // 저장됨 — 비밀값은 바로 지운다. 결과 한 줄은 창 안에만
    setValues(empty()); setShow(false); setDone(true)
    if (r.missing && r.missing.length > 0) setWarn(ko.seatConnPartial(r.missing.join(' · ')))
  }
  async function remove(e: React.FormEvent) {
    e.preventDefault()
    if (!reason.trim()) { setError(ko.seatReasonMissing); return }
    const res = await send('DELETE', { provider, reason, ...(mode === 'intune' ? { part: 'intune' } : {}) })
    if (!res) return
    if (!res.ok) { await failOf(res); return }
    close(delRef)
  }
  async function readFile(key: string, file: File | undefined) {
    if (!file) return
    const text = await file.text()
    setValues((v) => ({ ...v, [key]: text }))
  }

  // 창은 누를 때 찾는다 — 그리는 동안 ref 를 넘기지 않는다(react-hooks/refs)
  const open = (m: 'main' | 'intune', which: 'save' | 'del') => () => { reset(); setMode(m); (which === 'save' ? saveRef : delRef).current?.showModal() }
  const items = saved
    ? [{ label: ko.seatConnChange, onSelect: open('main', 'save') },
      { label: ko.seatConnDelete, danger: true, onSelect: open('main', 'del') },
      ...(intune ? (intune.saved
        ? [{ label: ko.intuneChange, onSelect: open('intune', 'save') }, { label: ko.intuneDelete, danger: true, onSelect: open('intune', 'del') }]
        : [{ label: ko.intuneAdd, onSelect: open('intune', 'save'), disabled: !canSeal }]) : [])]
    : [{ label: ko.seatConnAdd, onSelect: open('main', 'save'), disabled: !canSeal }]
  const saveTitle = mode === 'intune' ? (intune?.saved ? ko.intuneChange : ko.intuneAddTitle) : saved ? ko.seatConnChangeTitle(label) : ko.seatConnAddTitle(label)
  const set = (key: string, v: string) => { setValues((x) => ({ ...x, [key]: v })); if (error) setError('') }

  return (
    <>
      <span title={!saved && !canSeal ? ko.seatConnNoSeal : undefined}>
        <MoreMenu items={items} label={`${label} ${ko.seatMenu}`} buttonClass="btn btn--sm more__btn" />
      </span>

      <dialog ref={saveRef} className="log-review__dialog" aria-labelledby={`${id}-st`} onClose={() => { if (done) close(saveRef) }}>
        <h2 id={`${id}-st`} className="log-review__dialog-title">{saveTitle}</h2>
        <form onSubmit={save} className="log-review__form" noValidate aria-labelledby={`${id}-st`}>
          {fields.map((f, i) => (
            <label key={f.key} className="log-review__field" htmlFor={`${id}-${f.key}`}>
              {SEAT_CONN_FIELDS[f.key]}
              {f.kind === 'json' ? (
                <>
                  <textarea id={`${id}-${f.key}`} className="input tnum" rows={4} value={values[f.key]} required autoFocus={i === 0}
                    spellCheck={false} autoComplete="off" disabled={done} onChange={(e) => set(f.key, e.target.value)} />
                  <input type="file" accept="application/json,.json" aria-label={`${SEAT_CONN_FIELDS[f.key]} ${ko.seatConnFile}`} disabled={done}
                    onChange={(e) => void readFile(f.key, e.target.files?.[0])} />
                </>
              ) : f.kind === 'secret' ? (
                <span className="login__pw">
                  <input id={`${id}-${f.key}`} className="input tnum" type={show ? 'text' : 'password'} value={values[f.key]} required
                    autoComplete="new-password" spellCheck={false} disabled={done}
                    onChange={(e) => { set(f.key, e.target.value); if (!e.target.value) setShow(false) }} />
                  {values[f.key] && (
                    <button type="button" className="login__show" aria-pressed={show} aria-controls={`${id}-${f.key}`} onClick={() => setShow((v) => !v)}>
                      {show ? ko.seatHide : ko.seatShow}
                    </button>
                  )}
                </span>
              ) : (
                <input id={`${id}-${f.key}`} className="input tnum" type={f.kind === 'email' ? 'email' : 'text'} value={values[f.key]} required
                  autoFocus={i === 0} spellCheck={false} autoComplete="off" disabled={done} onChange={(e) => set(f.key, e.target.value)} />
              )}
            </label>
          ))}
          <label className="log-review__field" htmlFor={`${id}-why`}>
            {ko.seatReasonLabel}
            <textarea id={`${id}-why`} rows={2} maxLength={200} value={reason} required disabled={done}
              aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => { setReason(e.target.value); if (error) setError('') }} />
          </label>
          {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
          {done && !warn && <p role="status" className="field-done">{ko.seatConnOk}</p>}
          {done && warn && <p role="status" className="field-warn">{warn}</p>}
          <div className="log-review__actions">
            {done ? (
              <button type="button" className="btn btn--primary" onClick={() => close(saveRef)}>{ko.seatClose}</button>
            ) : (
              <>
                <button type="button" className="btn" onClick={() => { saveRef.current?.close(); reset() }}>{ko.cancel}</button>
                <button type="submit" className="btn btn--primary" disabled={busy}>{ko.save}</button>
              </>
            )}
          </div>
        </form>
      </dialog>

      <dialog ref={delRef} className="log-review__dialog" aria-labelledby={`${id}-dt`}>
        <h2 id={`${id}-dt`} className="log-review__dialog-title">{mode === 'intune' ? ko.intuneDelete : ko.seatConnDeleteTitle(label)}</h2>
        <p className="field-warn">{mode === 'intune' ? ko.intuneDeleteLine : seatDeleteLine(intune)}</p>
        <form onSubmit={remove} className="log-review__form" noValidate aria-labelledby={`${id}-dt`}>
          <label className="log-review__field" htmlFor={`${id}-dwhy`}>
            {ko.seatReasonLabel}
            <textarea id={`${id}-dwhy`} rows={2} maxLength={200} value={reason} required
              aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-derr` : undefined}
              onChange={(e) => { setReason(e.target.value); if (error) setError('') }} />
          </label>
          {error && <p id={`${id}-derr`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            {/* 지우는 확인 창은 안전한 쪽(취소)에 처음 초점(Modern Web Guidance dialog) */}
            <button type="button" className="btn" autoFocus onClick={() => { delRef.current?.close(); reset() }}>{ko.cancel}</button>
            <button type="submit" className="btn btn--danger" disabled={busy}>{ko.seatDeleteDo}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
