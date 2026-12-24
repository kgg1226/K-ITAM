'use client'

// 서버 · 네트워크 작업 기록 창(03-flows 45, 03-decisions 13-324 · 리뷰 R-276, 기준 그림 site-work-1222 1안).
// 자산 상세 ⋯ "작업 기록" 은 주소 `?do=site-work` 로 와 창이 열린 채 그려지고(`openAtStart`), 자산 목록 일괄 작업 줄은 버튼(`button`)으로 연다.
// 모양은 반출 기록 창과 같은 13-241 모달 꼴 — 설명 문장 없이 칸 이름만(13-247). 판정은 service 와 같은 `siteWorkProblem`(rules).

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { personOptionLabel } from '@/core/domain/person-sub'
import { DateInput } from '@/core/ui/date-input'
import { ko } from '../locales/ko'
import { SITE_WORK_CONTENT_MAX, SITE_WORK_KINDS, SITE_WORK_VENDOR_MAX, siteWorkProblem } from '../rules'
import type { Person } from './loan-parts'

export type SiteWorkProps = {
  /** 고를 수 있는 임직원(재직 · 휴직) — 작업자 · 승인자 칸이 같이 쓴다 */
  people: Person[]
  /** 기록하는 본인의 임직원 id — 승인자 칸에서 뺀다 */
  me: string | null
  /** 외부 업체 이름 제안(계약 업체 · 지난 작업 기록) */
  vendors: string[]
  today: string
}

export function SiteWorkDialog({ ids, people, me, vendors, today, openAtStart = false, button, disabled, disabledTitle, onDone }: SiteWorkProps & {
  ids: string[]
  openAtStart?: boolean
  /** 일괄 작업 줄의 버튼 글. 없으면 버튼 없이 창만(자산 상세 ⋯ 주소로 연다) */
  button?: string
  disabled?: boolean
  disabledTitle?: string
  onDone?: () => void
}) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const empty = { workedOn: today, kind: '', workerType: 'PERSON', workerId: '', vendor: '', approverId: '', content: '' }
  const [v, setV] = useState(empty)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (openAtStart && ref.current && !ref.current.open) ref.current.showModal()
  }, [openAtStart])
  const bad = siteWorkProblem(v, today, me)
  const dayBad = v.workedOn !== '' && bad?.field === 'workedOn' ? bad.message : ''
  const set = (p: Partial<typeof v>) => { setV({ ...v, ...p }); setError('') }
  // 승인자 칸 — 본인 · 작업자로 고른 임직원은 고를 수 없게 줄을 잠그고 이유를 title 로(03-flows 45 "승인자")
  const blocked = (pid: string) => pid === me || (v.workerType === 'PERSON' && pid === v.workerId)

  // 주소로 연 창은 닫을 때 `?do=` 를 걷는다 — 새로 그릴 때 다시 열리지 않게
  const onClose = () => {
    setV(empty); setError('')
    if (openAtStart) router.replace(window.location.pathname, { scroll: false })
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (bad) { setError(bad.message); return }
    setBusy(true)
    const res = await fetch('/api/lifecycle/site-work', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ids, workedOn: v.workedOn, kind: v.kind, workerType: v.workerType,
        workerId: v.workerType === 'PERSON' ? v.workerId : null,
        vendor: v.workerType === 'VENDOR' ? v.vendor : null,
        approverId: v.approverId, content: v.content.trim() || null,
      }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError((j.message as string | undefined) ?? ko.failed)
      return
    }
    ref.current?.close()
    onDone?.()
    router.refresh()
  }

  return (
    <>
      {button && (
        <button type="button" className="btn" disabled={disabled} title={disabled ? disabledTitle : undefined}
          onClick={() => ref.current?.showModal()}>{button}</button>
      )}
      <dialog ref={ref} className="log-review__dialog carry-dialog" aria-labelledby={`${id}-dlg`} onClose={onClose}>
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{ids.length > 1 ? ko.siteWork.titleMany(ids.length) : ko.siteWork.title}</h2>
        <form onSubmit={save} className="log-review__form" noValidate>
          <div className="log-review__field">
            <label htmlFor={`${id}-on`}>{ko.siteWork.workedOn}</label>
            <DateInput id={`${id}-on`} required value={v.workedOn} placeholder=""
              aria-describedby={dayBad ? `${id}-on-err` : undefined} onChange={(x) => set({ workedOn: x })} />
          </div>
          {dayBad && <p id={`${id}-on-err`} className="field-error">{dayBad}</p>}
          <div className="log-review__field">
            <label htmlFor={`${id}-kind`}>{ko.siteWork.kind}</label>
            <select id={`${id}-kind`} required value={v.kind} onChange={(e) => set({ kind: e.target.value })}>
              <option value="" disabled>{ko.siteWork.pick}</option>
              {SITE_WORK_KINDS.map((k) => <option key={k} value={k}>{ko.siteWorkKind[k]}</option>)}
            </select>
          </div>
          {/* 작업자 — 세그먼트 "임직원 · 외부 업체"(화면 테마 세그먼트와 같은 꼴, aria-pressed) */}
          <div className="log-review__field">
            <span id={`${id}-wt`}>{ko.siteWork.worker}</span>
            <div className="seg" role="group" aria-labelledby={`${id}-wt`}>
              {(['PERSON', 'VENDOR'] as const).map((t) => (
                <button key={t} type="button" className={v.workerType === t ? 'on' : undefined} aria-pressed={v.workerType === t}
                  onClick={() => set({ workerType: t })}>{t === 'PERSON' ? ko.siteWork.workerPerson : ko.siteWork.workerVendor}</button>
              ))}
            </div>
          </div>
          {v.workerType === 'PERSON' ? (
            <div className="log-review__field">
              <label htmlFor={`${id}-worker`}>{ko.siteWork.workerPerson}</label>
              <select id={`${id}-worker`} required value={v.workerId} onChange={(e) => set({ workerId: e.target.value })}>
                <option value="" disabled>{ko.siteWork.pick}</option>
                {people.map((p) => <option key={p.id} value={p.id}>{personOptionLabel(p)}</option>)}
              </select>
            </div>
          ) : (
            <div className="log-review__field">
              <label htmlFor={`${id}-vendor`}>{ko.siteWork.vendor}</label>
              {/* 제안 목록은 datalist — 목록에 없는 이름도 그대로 적는다(03-flows 45 "작업자") */}
              <input id={`${id}-vendor`} required maxLength={SITE_WORK_VENDOR_MAX} list={`${id}-vendors`} autoComplete="off"
                value={v.vendor} onChange={(e) => set({ vendor: e.target.value })} />
              <datalist id={`${id}-vendors`}>
                {vendors.map((n) => <option key={n} value={n} />)}
              </datalist>
            </div>
          )}
          <div className="log-review__field">
            <label htmlFor={`${id}-approver`}>{ko.siteWork.approver}</label>
            <select id={`${id}-approver`} required value={v.approverId} onChange={(e) => set({ approverId: e.target.value })}>
              <option value="" disabled>{ko.siteWork.pick}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id} disabled={blocked(p.id)} title={blocked(p.id) ? ko.siteWork.selfTitle : undefined}>
                  {personOptionLabel(p)}
                </option>
              ))}
            </select>
          </div>
          <div className="log-review__field">
            <label htmlFor={`${id}-content`}>{ko.siteWork.content}</label>
            <textarea id={`${id}-content`} rows={3} maxLength={SITE_WORK_CONTENT_MAX} value={v.content} onChange={(e) => set({ content: e.target.value })} />
          </div>
          {error && !dayBad && <p role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.cancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy || bad !== null}>{ko.siteWork.save}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
