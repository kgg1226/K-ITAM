'use client'

// 보안 위반 조치 기록 창(03-flows 46 "조치 기록", 03-decisions 13-325 · 리뷰 R-277, 기준 그림 violation-action-1222 1안).
// 13-241 모달 꼴 — 조치 세그먼트 넷 · 날짜(오늘 기본) · 메모. 판정은 service 와 같은 `violationActionProblem`(rules).
// 해당 없음은 메모 필수 — 저장 버튼을 막지 않고 누르면 오류 한 줄(screens "조치 필요").

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { DateInput } from '@/core/ui/date-input'
import { ko } from '../locales/ko'
import { VIOLATION_ACTIONS, VIOLATION_MEMO_MAX, violationActionProblem } from '../rules'

export function ViolationActionDialog({ id, title, detectedOn, today, current }: {
  id: string
  /** 창 머리 "종류 · 대상" */
  title: string
  detectedOn: string
  today: string
  /** 지금 기록된 조치 — 다시 기록할 때 미리 채운다 */
  current: { action: string | null; actionOn: string | null; memo: string | null }
}) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const uid = useId()
  const empty = { action: current.action ?? '', actionOn: today, memo: current.memo ?? '' }
  const [v, setV] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const set = (p: Partial<typeof v>) => { setV({ ...v, ...p }); setError('') }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const bad = violationActionProblem(v, detectedOn, today)
    if (bad) { setError(ko.violation.problem[bad]!); return }
    setBusy(true)
    const res = await fetch(`/api/loss/violations/${id}/action`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: v.action, actionOn: v.actionOn, memo: v.memo.trim() || null }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.violation.failed }))
      setError((j.message as string | undefined) ?? ko.violation.failed)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  return (
    <>
      <button type="button" className="btn btn--sm" onClick={() => ref.current?.showModal()}>{ko.violation.record}</button>
      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${uid}-dlg`} onClose={() => { setV(empty); setError('') }}>
        <h2 id={`${uid}-dlg`} className="log-review__dialog-title">{title}</h2>
        <form onSubmit={save} className="log-review__form" noValidate>
          {/* 조치 — 세그먼트(화면 테마 세그먼트와 같은 꼴, aria-pressed) */}
          <div className="log-review__field">
            <span id={`${uid}-act`}>{ko.violation.fieldAction}</span>
            <div className="seg" role="group" aria-labelledby={`${uid}-act`}>
              {VIOLATION_ACTIONS.map((a) => (
                <button key={a} type="button" className={v.action === a ? 'on' : undefined} aria-pressed={v.action === a}
                  onClick={() => set({ action: a })}>{ko.violationAction[a]}</button>
              ))}
            </div>
          </div>
          <div className="log-review__field">
            <label htmlFor={`${uid}-on`}>{ko.violation.fieldOn}</label>
            <DateInput id={`${uid}-on`} required value={v.actionOn} placeholder="" onChange={(x) => set({ actionOn: x })} />
          </div>
          <div className="log-review__field">
            <label htmlFor={`${uid}-memo`}>{ko.violation.fieldMemo}</label>
            <textarea id={`${uid}-memo`} rows={3} maxLength={VIOLATION_MEMO_MAX} value={v.memo}
              required={v.action === 'NOT_APPLICABLE'} aria-describedby={error ? `${uid}-err` : undefined}
              onChange={(e) => set({ memo: e.target.value })} />
          </div>
          {error && <p id={`${uid}-err`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.violation.cancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy}>{ko.violation.save}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
