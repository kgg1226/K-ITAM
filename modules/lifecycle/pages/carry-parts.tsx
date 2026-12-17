'use client'

// 기기 반출입 창(screens "자산 상세" 2026-12-17, 03-flows 29, 03-decisions 13-256, 리뷰 R-194).
// ⋯ 의 "반출 기록" · "반입 기록" 은 주소 `?carry=out` · `?carry=in` 으로 와 창이 열린 채 그려진다. 반입 연장은 대여 연장 창(`LoanExtend`)을
// 그대로 쓴다(두 벌 만들지 않음). 승인자 칸은 보조저장매체 배정과 같은 조각(`ApproverField`, 13-256 ①).
// 화면 글은 13-247 — 설명 문장 없이 칸 이름만. 판정은 service 와 같은 `carryProblem` · `carryInProblem`(rules).

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { CARRY_REASONS, LOAN_REASON_MAX } from '@/core/domain/asset/rules'
import { DateInput } from '@/core/ui/date-input'
import { ko } from '../locales/ko'
import { carryDueProblem, carryInProblem, carryOutAtProblem, carryProblem } from '../rules'
import { ApproverField, type Person } from './loan-parts'

/** 창을 연 주소의 `?carry=` 를 걷는다 — 새로 그릴 때 다시 열리지 않게 */
function useDialog(openAtStart: boolean) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (openAtStart && ref.current && !ref.current.open) ref.current.showModal()
  }, [openAtStart])
  const onClose = () => router.replace(window.location.pathname, { scroll: false })
  return { ref, router, onClose }
}

async function post(url: string, body: unknown): Promise<string | null> {
  const res = await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return null
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return (j.message as string | undefined) ?? ko.failed
}

/**
 * 반출 기록 창 — 반출일(기본 오늘) · 사유(수리 맡김 · 외부 설치 · 출장/행사 · 기타) · 메모(기타일 때만, 필수) · 승인자 · 반입 예정일(기본 비움).
 * 날짜 칸 아래 붉은 글자는 날짜를 고른 뒤에만 보인다. 이른 · 늦은 날도 칸이 받아 이 글자로 알린다(대여 칸과 같은 이유 — R-193).
 */
export function CarryOutDialog({ assetId, people, today, openAtStart }: {
  assetId: string; people: Person[]; today: string; openAtStart: boolean
}) {
  const { ref, router, onClose } = useDialog(openAtStart)
  const id = useId()
  const [v, setV] = useState({ outAt: today, reason: '', memo: '', approverId: '', dueAt: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bad = carryProblem(v, today)
  const outBad = v.outAt !== '' ? (carryOutAtProblem(v.outAt, today) ?? '') : ''
  const dueBad = v.dueAt !== '' ? (carryDueProblem(v.dueAt, v.outAt) ?? '') : ''
  const set = (p: Partial<typeof v>) => { setV({ ...v, ...p }); setError('') }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (bad) { setError(bad.message); return }
    setBusy(true)
    const msg = await post(`/api/lifecycle/assets/${assetId}/carry-out`, { ...v, memo: v.reason === 'OTHER' ? v.memo : null })
    setBusy(false)
    if (msg) { setError(msg); return }
    ref.current?.close()
    router.refresh()
  }

  return (
    <dialog ref={ref} className="log-review__dialog carry-dialog" aria-labelledby={`${id}-dlg`} onClose={onClose}>
      <h2 id={`${id}-dlg`} className="log-review__dialog-title">{ko.carry.out}</h2>
      <form onSubmit={save} className="log-review__form" noValidate>
        {/* 날짜 칸은 DateInput 하나(13-57) — 칸을 label 로 감싸지 않는다(달력 단추 이름이 섞인다) */}
        <div className="log-review__field">
          <label htmlFor={`${id}-out`}>{ko.carry.outAt}</label>
          <DateInput id={`${id}-out`} required value={v.outAt} placeholder=""
            aria-describedby={outBad ? `${id}-out-err` : undefined} onChange={(x) => set({ outAt: x })} />
        </div>
        {outBad && <p id={`${id}-out-err`} className="field-error">{outBad}</p>}
        <div className="log-review__field">
          <label htmlFor={`${id}-reason`}>{ko.carry.reason}</label>
          <select id={`${id}-reason`} required value={v.reason} onChange={(e) => set({ reason: e.target.value })}>
            <option value="" disabled>{ko.loan.pick}</option>
            {CARRY_REASONS.map((r) => <option key={r} value={r}>{ko.carryReason[r]}</option>)}
          </select>
        </div>
        {v.reason === 'OTHER' && (
          <div className="log-review__field">
            <label htmlFor={`${id}-memo`}>{ko.carry.memo}</label>
            <input id={`${id}-memo`} required maxLength={LOAN_REASON_MAX} value={v.memo} onChange={(e) => set({ memo: e.target.value })} />
          </div>
        )}
        <ApproverField people={people} value={v.approverId} onChange={(x) => set({ approverId: x })} className="log-review__field" />
        <div className="log-review__field">
          <label htmlFor={`${id}-due`}>{ko.carry.due}</label>
          <DateInput id={`${id}-due`} required value={v.dueAt} placeholder=""
            aria-describedby={dueBad ? `${id}-due-err` : undefined} onChange={(x) => set({ dueAt: x })} />
        </div>
        {dueBad && <p id={`${id}-due-err`} className="field-error">{dueBad}</p>}
        {error && !outBad && !dueBad && <p role="alert" className="field-error">{error}</p>}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.cancel}</button>
          <button type="submit" className="btn btn--primary" disabled={busy || bad !== null}>{ko.carry.save}</button>
        </div>
      </form>
    </dialog>
  )
}

/** 반입 기록 창 — 반입일(기본 오늘, 반출일 뒤 · 오늘 또는 앞) 하나 */
export function CarryInDialog({ assetId, outAt, today, openAtStart }: {
  assetId: string; outAt: string; today: string; openAtStart: boolean
}) {
  const { ref, router, onClose } = useDialog(openAtStart)
  const id = useId()
  const [inAt, setInAt] = useState(today)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bad = carryInProblem(inAt, outAt, today)
  const inBad = inAt !== '' ? (bad ?? '') : ''

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (bad) { setError(bad); return }
    setBusy(true)
    const msg = await post(`/api/lifecycle/assets/${assetId}/carry-in`, { inAt })
    setBusy(false)
    if (msg) { setError(msg); return }
    ref.current?.close()
    router.refresh()
  }

  return (
    <dialog ref={ref} className="log-review__dialog carry-dialog" aria-labelledby={`${id}-dlg`} onClose={onClose}>
      <h2 id={`${id}-dlg`} className="log-review__dialog-title">{ko.carry.in}</h2>
      <form onSubmit={save} className="log-review__form" noValidate>
        <div className="log-review__field">
          <label htmlFor={`${id}-in`}>{ko.carry.inAt}</label>
          <DateInput id={`${id}-in`} required value={inAt} placeholder=""
            aria-describedby={inBad ? `${id}-in-err` : undefined} onChange={(x) => { setInAt(x); setError('') }} />
        </div>
        {inBad && <p id={`${id}-in-err`} className="field-error">{inBad}</p>}
        {error && !inBad && <p role="alert" className="field-error">{error}</p>}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.cancel}</button>
          <button type="submit" className="btn btn--primary" disabled={busy || bad !== null}>{ko.carry.save}</button>
        </div>
      </form>
    </dialog>
  )
}
