'use client'

import { useEffect, useId, useRef, useState, type FormEvent } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { GUIDE_OPEN_EVENT } from '@/core/domain/task-guide'
import { ko } from '../locales/ko'
import { FEEDBACK_KINDS, LIMITS, cleanScreenPath, type FeedbackKind } from '../rules'

/**
 * 머리의 "의견 보내기" 와 그 창(screens "의견 보내기 창", 03-flows 24 "보내기", 그림 U8 ①).
 *
 * 네이티브 `<dialog>` 를 `showModal()` 로 연다 — 바탕을 막고 초점을 가두고 Esc 로 닫고 닫으면 단추로 초점을 돌려주는 일은
 * 브라우저가 한다(Modern Web Guidance `dialog`). 그래서 `role` · `aria-modal` · 초점 가두기 · Esc 처리를 따로 두지 않는다.
 * 닫아도 적던 글은 남는다 — 실수로 Esc 를 눌러도 다시 열면 그대로다. 보낸 뒤에만 비운다.
 *
 * 화면 경로는 **창을 연 순간**의 경로에서 언어 앞머리 · 질의 문자열 · `#` 뒤를 떼어 채운다(13-71). 서버가 한 번 더 다듬는다.
 */
export function FeedbackDialog() {
  const ref = useRef<HTMLDialogElement>(null)
  const titleRef = useRef<HTMLInputElement>(null)
  const pathname = usePathname()
  const id = useId()
  const [kind, setKind] = useState<FeedbackKind>('BUG')
  const [title, setTitle] = useState('')
  const [happened, setHappened] = useState('')
  const [expected, setExpected] = useState('')
  const [screen, setScreen] = useState('')
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [sentNo, setSentNo] = useState<number | null>(null)
  // 열려 있을 때만 폼을 그린다 — 닫힌 창 안의 칸 · 단추가 화면마다 남으면 그 화면의 폼(비밀번호 변경 등)과 섞인다.
  // 적던 글은 위 상태에 남으므로 다시 열면 그대로다
  const [isOpen, setIsOpen] = useState(false)

  function open() {
    setSentNo(null)
    setError(null)
    setScreen(cleanScreenPath(pathname) ?? '')
    setIsOpen(true)
    ref.current?.showModal()
  }

  // 업무 안내의 "의견 보내기" 단계(리뷰 R-343) — 머리 검색 칸은 core 라 이 모듈을 모르므로 창 이벤트로 연다(04-architecture-slots guideSteps)
  useEffect(() => {
    const onOpen = (e: Event) => {
      if ((e as CustomEvent<string>).detail !== 'feedback') return
      setSentNo(null)
      setError(null)
      setScreen(cleanScreenPath(pathname) ?? '')
      setIsOpen(true)
      ref.current?.showModal()
    }
    window.addEventListener(GUIDE_OPEN_EVENT, onOpen)
    return () => window.removeEventListener(GUIDE_OPEN_EVENT, onOpen)
  }, [pathname])

  // 폼이 그려진 뒤 제목 칸으로 — 첫 칸(종류)이 아니라 주로 적을 칸에 둔다(Modern Web Guidance `dialog` "주 칸에 autofocus")
  useEffect(() => {
    if (isOpen && sentNo === null) titleRef.current?.focus()
  }, [isOpen, sentNo])

  async function send(e: FormEvent) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setError(null)
    try {
      const res = await fetch('/api/feedback', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ kind, title, happened, expected: expected || null, screenPath: screen || null }),
      })
      const data = (await res.json().catch(() => ({}))) as { no?: number; message?: string }
      if (!res.ok || typeof data.no !== 'number') {
        setError(data.message ?? ko.sendFailed)
        return
      }
      setSentNo(data.no)
      setKind('BUG')
      setTitle('')
      setHappened('')
      setExpected('')
      setScreen('')
      router.refresh()
    } catch {
      setError(ko.sendFailed)
    } finally {
      setBusy(false)
    }
  }

  const close = () => ref.current?.close()

  return (
    <>
      <button type="button" className="btn top__send" aria-haspopup="dialog" onClick={open}>{ko.send}</button>
      <dialog ref={ref} className="fb-dialog" aria-labelledby={`${id}-title`} onClose={() => setIsOpen(false)}>
        <h2 id={`${id}-title`} className="fb-dialog__title">{ko.dialogTitle}</h2>
        {!isOpen ? null : sentNo !== null ? (
          <div className="fb-dialog__done">
            <p role="status" className="field-done">{ko.sent(sentNo)}</p>
            <div className="fb-dialog__actions">
              <button type="button" className="btn btn--primary" onClick={close}>{ko.close}</button>
            </div>
          </div>
        ) : (
          <form onSubmit={send} className="fb-dialog__form">
            <fieldset className="fb-kind">
              <legend>{ko.kindLabel}</legend>
              <div className="fb-kind__seg">
                {FEEDBACK_KINDS.map((k) => (
                  <label key={k} className={kind === k ? 'fb-kind__opt is-on' : 'fb-kind__opt'}>
                    <input type="radio" name="kind" value={k} checked={kind === k} onChange={() => setKind(k)} />
                    <span>{ko.kind[k]}</span>
                  </label>
                ))}
              </div>
              <p className="field-hint">{ko.kindHelp}</p>
            </fieldset>

            <label className="fb-field" htmlFor={`${id}-subject`}>
              <span>{ko.fieldTitle}</span>
              <input id={`${id}-subject`} ref={titleRef} type="text" required maxLength={LIMITS.title} value={title} onChange={(e) => setTitle(e.target.value)} />
            </label>
            <label className="fb-field" htmlFor={`${id}-happened`}>
              <span>{ko.happened}</span>
              <textarea id={`${id}-happened`} required rows={3} maxLength={LIMITS.body} value={happened} onChange={(e) => setHappened(e.target.value)} />
            </label>
            <label className="fb-field" htmlFor={`${id}-expected`}>
              <span>{ko.expected} <small>— {ko.optional}</small></span>
              <textarea id={`${id}-expected`} rows={2} maxLength={LIMITS.body} value={expected} onChange={(e) => setExpected(e.target.value)} />
            </label>
            <div className="fb-field">
              <label htmlFor={`${id}-screen`}>
                {ko.screen} <span className="tag tag--info fb-field__tag">{ko.prefilled}</span>
              </label>
              <div className="fb-screen">
                <input
                  id={`${id}-screen`} type="text" maxLength={LIMITS.screenPath} value={screen}
                  aria-describedby={`${id}-screen-help`} onChange={(e) => setScreen(e.target.value)}
                />
                {screen && (
                  <button type="button" className="fb-screen__clear" aria-label={ko.clearScreen} onClick={() => setScreen('')}>×</button>
                )}
              </div>
              <p id={`${id}-screen-help`} className="field-hint">{ko.screenHelp}</p>
            </div>

            {error && <p role="alert" className="field-error">{error}</p>}
            <div className="fb-dialog__actions">
              <button type="button" className="btn" onClick={close}>{ko.cancel}</button>
              <button type="submit" className="btn btn--primary" disabled={busy}>{busy ? ko.sending : ko.submit}</button>
            </div>
          </form>
        )}
      </dialog>
    </>
  )
}
