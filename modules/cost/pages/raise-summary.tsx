'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { ko } from '../locales/ko'

/**
 * 소프트웨어 상세 요약 줄의 "내년 예상 인상률" 값 칸(screens 소프트웨어 상세 "요약 줄", 03-decisions 13-225 · 리뷰 R-125, 기준 그림
 * `mockup/raise-place-1210/` 2안). 값(`text` — "n%" · "자동 — 근거 이름 n%" · "—")을 보이고, 입력할 수 있는 관리 책임자(`canInput`)에게만
 * "입력" 버튼을 둔다. 누르면 인상률 한 칸과 저장 · 취소만 있는 작은 입력 칸이 그 자리에 열린다.
 *
 * - 저장은 R-122 의 쓰기(`PUT /api/cost/software/{id}/raise`)를 그대로 쓴다 — 판정(자동 값이 없을 때만 · 금액 공개 범위)은 service 가 다시 한다.
 * - 비우고 저장하면 null(자동) — 소프트웨어 수정 칸과 같다.
 * - 초점: 열면 입력 칸으로, 저장 · 취소(Esc 포함)로 닫으면 "입력" 버튼으로 돌아온다. 오류는 칸 아래 `role="alert"` 로 읽고 칸에 `aria-describedby` 로 잇는다.
 */
export function RaiseSummary({ softwareId, version, text, admin, canInput }: {
  softwareId: string
  /** 소프트웨어의 판 — 화면이 본 판이 낡았으면 service 가 거절한다(409) */
  version: number
  text: string
  /** 관리자 값(입력 칸을 열 때 채운다). 없으면 빈 칸 */
  admin: number | null
  canInput: boolean
}) {
  const router = useRouter()
  const errorId = useId()
  const [open, setOpen] = useState(false)
  const [value, setValue] = useState(admin == null ? '' : String(admin))
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inputRef = useRef<HTMLInputElement>(null)
  const openRef = useRef<HTMLButtonElement>(null)
  /** 닫은 뒤 초점을 "입력" 버튼으로 돌릴지 — 처음 그릴 때는 옮기지 않는다 */
  const returnFocus = useRef(false)

  useEffect(() => {
    if (open) inputRef.current?.focus()
    else if (returnFocus.current) {
      returnFocus.current = false
      openRef.current?.focus()
    }
  }, [open])

  function close() {
    returnFocus.current = true
    setOpen(false)
    setError('')
    setValue(admin == null ? '' : String(admin))
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await fetch(`/api/cost/software/${softwareId}/raise`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, expectedRaisePct: value.trim() === '' ? null : value.trim() }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      inputRef.current?.focus()
      return
    }
    returnFocus.current = true
    setOpen(false)
    setBusy(false)
    router.refresh()
  }

  if (open) {
    return (
      <form className="raise-summary__form" onSubmit={save} onKeyDown={(e) => { if (e.key === 'Escape') close() }}>
        <input
          ref={inputRef} className="input" inputMode="decimal" autoComplete="off" maxLength={6} value={value}
          aria-label={ko.raiseLabel} aria-invalid={error ? true : undefined} aria-describedby={error ? errorId : undefined}
          onChange={(e) => setValue(e.target.value)}
        />
        <button type="submit" className="btn btn--primary" disabled={busy}>{ko.raiseSave}</button>
        <button type="button" className="btn" onClick={close} disabled={busy}>{ko.raiseCancel}</button>
        {error ? <p id={errorId} className="field-error" role="alert">{error}</p> : null}
      </form>
    )
  }
  return (
    <>
      <span>{text}</span>
      {canInput && (
        <button ref={openRef} type="button" className="btn btn--sm raise-summary__open" onClick={() => setOpen(true)}>
          {ko.raiseInput}
        </button>
      )}
    </>
  )
}
