'use client'

// 보조저장매체 대여 조각(screens "자산 상세" 2026-12-17, 03-flows 28, 03-decisions 13-255, 리뷰 R-193).
// 배정 칸의 승인자 · 사유 · 반납 예정일(`LoanFields`)과 연장 창(`LoanExtend`) — 기기 반출입(R-194)이 같은 조각을 쓴다(두 벌 만들지 않음).
// 화면 글은 13-247 — 설명 문장 없이 칸 이름만. 판정은 service 와 같은 `loanProblem`(rules).

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { personOptionLabel } from '@/core/domain/person-sub'
import { LOAN_REASON_MAX } from '@/core/domain/asset/rules'
import { showDate } from '@/core/ui/date'
import { DateInput } from '@/core/ui/date-input'
import { ko } from '../locales/ko'
import { loanDueProblem, loanProblem } from '../rules'

export type Person = { id: string; name: string; orgName: string | null; title: string | null }
export type LoanValue = { approverId: string; reason: string; dueAt: string }
export const EMPTY_LOAN: LoanValue = { approverId: '', reason: '', dueAt: '' }

/**
 * 배정 칸 아래 세 칸 — 승인자(사람 고르기) · 사유 · 반납 예정일(기본값 비움, 오늘 뒤). 셋 다 필수.
 * 날짜 칸 아래 붉은 글자는 날짜를 고른 뒤에만 보인다(고르기 전에는 단추만 꺼져 있다). 이른 날도 칸이 받아 이 글자로 알린다 —
 * `DateInput` 의 `min` 은 이른 날을 조용히 버려 칸 아래 문장(screens)을 낼 수 없다.
 */
export function LoanFields({ people, value, onChange, today }: {
  people: Person[]; value: LoanValue; onChange: (v: LoanValue) => void; today: string
}) {
  const id = useId()
  const dueBad = value.dueAt !== '' ? (loanDueProblem(value.dueAt, today) ?? '') : ''
  return (
    <>
      <ApproverField people={people} value={value.approverId} onChange={(v) => onChange({ ...value, approverId: v })} className="actions__field" />
      <div className="actions__field actions__field--wide">
        <label htmlFor={`${id}-reason`}>{ko.loan.reason}</label>
        <input id={`${id}-reason`} required maxLength={LOAN_REASON_MAX} value={value.reason}
          onChange={(e) => onChange({ ...value, reason: e.target.value })} />
      </div>
      <div className="actions__field">
        <label htmlFor={`${id}-due`}>{ko.loan.due}</label>
        <DateInput id={`${id}-due`} required value={value.dueAt} placeholder=""
          aria-describedby={dueBad ? `${id}-due-err` : undefined} onChange={(v) => onChange({ ...value, dueAt: v })} />
        {dueBad && <p id={`${id}-due-err`} className="field-error">{dueBad}</p>}
      </div>
    </>
  )
}

/**
 * 승인자 칸 — 사람 고르기(필수, 비활성 자리표시 `value=""`). 보조저장매체 배정(R-193)과 반출 기록(R-194)이 같은 조각을 쓴다(13-256 ①).
 * 칸 바깥 상자의 class 만 부르는 쪽이 고른다(배정 칸 · 창 칸).
 */
export function ApproverField({ people, value, onChange, className }: {
  people: Person[]; value: string; onChange: (v: string) => void; className: string
}) {
  const id = useId()
  return (
    <div className={className}>
      <label htmlFor={`${id}-approver`}>{ko.loan.approver}</label>
      <select id={`${id}-approver`} required value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" disabled>{ko.loan.pick}</option>
        {people.map((p) => <option key={p.id} value={p.id}>{personOptionLabel(p)}</option>)}
      </select>
    </div>
  )
}

/** 연장 창의 말 — 대여 연장(기본)과 반입 연장(R-194)이 같은 창을 쓴다 */
export type ExtendWords = { nowDue: string; newDue: string; dueMissing: string }
const LOAN_WORDS: ExtendWords = { nowDue: ko.loan.nowDue, newDue: ko.loan.newDue, dueMissing: ko.loanDueMissing }

/**
 * 대여 연장 창 — 제목 "대여 연장", 읽기 전용 "지금 반납 예정 날짜", 새 반납 예정일 · 연장 사유(여러 줄, 필수). 승인자는 창에 없다.
 * 네이티브 `<dialog>` 를 `showModal()` 로 연다(Modern Web Guidance `dialog` — 바탕 막기 · 초점 · Esc 는 브라우저가 한다).
 * ⋯ 의 "대여 연장" 은 주소 `?extend=1` 로 와 창이 열린 채 그려진다(`openAtStart`). 메타 줄 끝 "연장" 단추는 `button` 이 있을 때만.
 */
export function LoanExtend({ url, dueAt, today, title, button, openAtStart, words = LOAN_WORDS }: {
  /** 저장할 곳 — 보조저장매체 `/api/lifecycle/assets/{id}/loan-extend`, 반입 연장 `…/carry-extend` */
  url: string
  /** 지금 반납 예정일 `YYYY-MM-DD` */
  dueAt: string
  today: string
  title: string
  /** 메타 줄 끝 보조 단추의 글. 없으면 단추를 그리지 않는다 */
  button?: string
  openAtStart?: boolean
  /** 칸 이름 · 날짜 빈 칸 글 — 반입 연장이 바꾼다 */
  words?: ExtendWords
}) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [due, setDue] = useState('')
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bad = loanProblem({ dueAt: due, reason }, today, dueAt, false, words.dueMissing)
  const dueBad = due !== '' ? (loanDueProblem(due, today, dueAt, words.dueMissing) ?? '') : ''

  // ⋯ 의 "대여 연장" 으로 왔으면 그려지자마자 연다
  useEffect(() => {
    if (openAtStart && ref.current && !ref.current.open) ref.current.showModal()
  }, [openAtStart])

  function open() {
    setDue(''); setReason(''); setError('')
    ref.current?.showModal()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (bad) { setError(bad.message); return }
    setBusy(true); setError('')
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ dueAt: due, reason }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError((j.message as string | undefined) ?? ko.failed)
      return
    }
    // 닫히면 onClose 가 ⋯ 에서 온 주소의 `?extend=1` 을 걷는다
    ref.current?.close()
    router.refresh()
  }

  return (
    <>
      {button && <button type="button" className="btn btn--sm loan-meta__btn" aria-haspopup="dialog" onClick={open}>{button}</button>}
      <dialog
        ref={ref}
        className="log-review__dialog loan-extend" aria-labelledby={`${id}-dlg`}
        // ⋯ 에서 열린 창이면 주소의 `?extend=1` 을 걷는다 — 새로 그릴 때 다시 열리지 않게
        onClose={() => { if (openAtStart) router.replace(window.location.pathname, { scroll: false }) }}
      >
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{title}</h2>
        <form onSubmit={save} className="log-review__form" noValidate>
          <p className="loan-extend__now">
            <span>{words.nowDue}</span>
            <strong className="num">{showDate(dueAt)}</strong>
          </p>
          {/* 날짜 칸은 DateInput 하나(13-57) — 칸을 label 로 감싸지 않는다(달력 단추 이름이 섞인다) */}
          <div className="log-review__field">
            <label htmlFor={`${id}-due`}>{words.newDue}</label>
            <DateInput id={`${id}-due`} required value={due} placeholder=""
              aria-describedby={dueBad ? `${id}-due-err` : undefined} onChange={(v) => { setDue(v); setError('') }} />
          </div>
          {dueBad && <p id={`${id}-due-err`} className="field-error">{dueBad}</p>}
          <label className="log-review__field" htmlFor={`${id}-reason`}>
            {ko.loan.extendReason}
            <textarea id={`${id}-reason`} rows={3} required maxLength={LOAN_REASON_MAX} value={reason}
              onChange={(e) => { setReason(e.target.value); setError('') }} />
          </label>
          {error && !dueBad && <p role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.cancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy || bad !== null}>{ko.save}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
