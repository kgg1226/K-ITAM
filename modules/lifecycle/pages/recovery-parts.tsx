'use client'

// 핵심 자산 복구 계획 창(screens "자산 상세" 2026-12-23, 03-flows 40, 03-decisions 13-302, 리뷰 R-256).
// 구획 ⋯ 의 "복구 계획 수정" · "복구 시험 기록" 은 주소 `?recovery=plan` · `?recovery=test` 로 와 창이 열린 채 그려진다(반출 창과 같은 꼴).
// 화면 글은 13-247 — 설명 문장 없이 칸 이름만. 판정은 service 와 같은 `recoveryPlanProblem` · `recoveryTestProblem`(rules).
// 네이티브 `<dialog>` 를 `showModal()` 로 연다(Modern Web Guidance `dialog` — 바탕 막기 · 초점 · Esc 는 브라우저가 한다).

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { DateInput } from '@/core/ui/date-input'
import { showDate } from '@/core/ui/date'
import { personOptionLabel } from '@/core/domain/person-sub'
import { ko } from '../locales/ko'
import {
  RECOVERY_HOURS_MAX, RECOVERY_POINTS, RECOVERY_TEXT_MAX, RECOVERY_TIMES, recoveryMinutesOf, recoveryOver, recoveryPlanProblem, recoveryTestProblem,
  type RecoveryTime,
} from '../rules'
import type { RecoveryTestDto } from '../dto'
import type { Person } from './loan-parts'

const w = ko.recovery

/** 창을 연 주소의 `?recovery=` 를 걷는다 — 새로 그릴 때 다시 열리지 않게 */
function useDialog(openAtStart: boolean) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    if (openAtStart && ref.current && !ref.current.open) ref.current.showModal()
  }, [openAtStart])
  const onClose = () => router.replace(window.location.pathname, { scroll: false })
  return { ref, router, onClose }
}

async function send(method: 'PUT' | 'POST', url: string, body: unknown): Promise<string | null> {
  const res = await fetch(url, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
  if (res.ok) return null
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return (j.message as string | undefined) ?? ko.failed
}

export type RecoveryPlanValue = {
  version: number | null
  rto: string | null; rpo: string | null; alternative: string | null; ownerId: string | null; docId: string | null
}

/**
 * 복구 계획 수정 창 — 복구 목표 시간(필수) · 데이터 손실 허용(선택) · 대체 수단 200자 · 복구 담당(비우면 관리 책임자) · 절차 문서(이 자산의 첨부).
 * 복구 담당 칸의 첫 값 "관리 책임자" 는 따로 정하지 않는다는 뜻 — 관리 책임자가 바뀌면 따라간다(03-flows 40).
 */
export function RecoveryPlanDialog({ assetId, plan, people, docs, openAtStart }: {
  assetId: string; plan: RecoveryPlanValue; people: Person[]; docs: { id: string; filename: string }[]; openAtStart: boolean
}) {
  const { ref, router, onClose } = useDialog(openAtStart)
  const id = useId()
  const [v, setV] = useState({
    rto: plan.rto ?? '', rpo: plan.rpo ?? '', alternative: plan.alternative ?? '', ownerId: plan.ownerId ?? '', attachmentId: plan.docId ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const bad = recoveryPlanProblem(v)
  const set = (p: Partial<typeof v>) => { setV({ ...v, ...p }); setError('') }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (bad) { setError(bad.message); return }
    setBusy(true)
    const msg = await send('PUT', `/api/lifecycle/assets/${assetId}/recovery`, {
      version: plan.version, rto: v.rto, rpo: v.rpo || null, alternative: v.alternative || null,
      ownerId: v.ownerId || null, attachmentId: v.attachmentId || null,
    })
    setBusy(false)
    if (msg) { setError(msg); return }
    ref.current?.close()
    router.refresh()
  }

  return (
    <dialog ref={ref} className="log-review__dialog recovery-dialog" aria-labelledby={`${id}-dlg`} onClose={onClose}>
      <h2 id={`${id}-dlg`} className="log-review__dialog-title">{w.editMenu}</h2>
      <form onSubmit={save} className="log-review__form" noValidate>
        <div className="log-review__field">
          <label htmlFor={`${id}-rto`}>{w.rto}</label>
          <select id={`${id}-rto`} required value={v.rto} onChange={(e) => set({ rto: e.target.value })}>
            <option value="" disabled>{ko.loan.pick}</option>
            {RECOVERY_TIMES.map((x) => <option key={x} value={x}>{ko.recoveryTime[x]}</option>)}
          </select>
        </div>
        <div className="log-review__field">
          <label htmlFor={`${id}-rpo`}>{w.rpo}</label>
          <select id={`${id}-rpo`} value={v.rpo} onChange={(e) => set({ rpo: e.target.value })}>
            <option value="">—</option>
            {RECOVERY_POINTS.map((x) => <option key={x} value={x}>{ko.recoveryPoint[x]}</option>)}
          </select>
        </div>
        <div className="log-review__field">
          <label htmlFor={`${id}-alt`}>{w.alternative}</label>
          <input id={`${id}-alt`} maxLength={RECOVERY_TEXT_MAX} value={v.alternative} onChange={(e) => set({ alternative: e.target.value })} />
        </div>
        <div className="log-review__field">
          <label htmlFor={`${id}-owner`}>{w.owner}</label>
          <select id={`${id}-owner`} value={v.ownerId} onChange={(e) => set({ ownerId: e.target.value })}>
            <option value="">{w.ownerDefault}</option>
            {people.map((p) => <option key={p.id} value={p.id}>{personOptionLabel(p)}</option>)}
          </select>
        </div>
        <div className="log-review__field">
          <label htmlFor={`${id}-doc`}>{w.doc}</label>
          <select id={`${id}-doc`} value={v.attachmentId} onChange={(e) => set({ attachmentId: e.target.value })}>
            <option value="">{w.docNone}</option>
            {docs.map((d) => <option key={d.id} value={d.id}>{d.filename}</option>)}
          </select>
        </div>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.cancel}</button>
          <button type="submit" className="btn btn--primary" disabled={busy || bad !== null}>{w.save}</button>
        </div>
      </form>
    </dialog>
  )
}

const MINUTE_STEPS = [0, 10, 20, 30, 40, 50] as const

/**
 * 복구 시험 기록 창 — 시험일(기본 오늘, 오늘 또는 앞) · 걸린 시간(시간 0~72 · 분 10분 단위) · 개선 사항 200자.
 * 걸린 시간이 복구 목표 시간을 넘으면 개선 사항이 필수다(서버도 같은 판정). 저장한 기록은 고치거나 지우지 않는다.
 */
export function RecoveryTestDialog({ assetId, rto, today, openAtStart }: {
  assetId: string; rto: RecoveryTime; today: string; openAtStart: boolean
}) {
  const { ref, router, onClose } = useDialog(openAtStart)
  const id = useId()
  const [v, setV] = useState({ testedOn: today, hours: '', minutes: '0', note: '' })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const input = { testedOn: v.testedOn, hours: v.hours === '' ? Number.NaN : Number(v.hours), minutes: Number(v.minutes), note: v.note }
  const bad = recoveryTestProblem(input, today, rto)
  const took = recoveryMinutesOf(input.hours, input.minutes)
  const over = took !== null && recoveryOver(took, rto)
  const dayBad = v.testedOn !== '' && bad?.field === 'testedOn' ? bad.message : ''
  const set = (p: Partial<typeof v>) => { setV({ ...v, ...p }); setError('') }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (bad) { setError(bad.message); return }
    setBusy(true)
    const msg = await send('POST', `/api/lifecycle/assets/${assetId}/recovery/tests`, {
      testedOn: input.testedOn, hours: input.hours, minutes: input.minutes, note: v.note || null,
    })
    setBusy(false)
    if (msg) { setError(msg); return }
    ref.current?.close()
    router.refresh()
  }

  return (
    <dialog ref={ref} className="log-review__dialog recovery-dialog" aria-labelledby={`${id}-dlg`} onClose={onClose}>
      <h2 id={`${id}-dlg`} className="log-review__dialog-title">{w.testMenu}</h2>
      <form onSubmit={save} className="log-review__form" noValidate>
        <div className="log-review__field">
          <label htmlFor={`${id}-on`}>{w.testedOn}</label>
          <DateInput id={`${id}-on`} required value={v.testedOn} placeholder=""
            aria-describedby={dayBad ? `${id}-on-err` : undefined} onChange={(x) => set({ testedOn: x })} />
        </div>
        {dayBad && <p id={`${id}-on-err`} className="field-error">{dayBad}</p>}
        <fieldset className="log-review__field recovery-dialog__took">
          <legend>{w.took}</legend>
          <span className="recovery-dialog__pair">
            <input id={`${id}-h`} type="number" inputMode="numeric" min={0} max={RECOVERY_HOURS_MAX} step={1} required
              aria-label={`${w.took} ${w.hours}`} value={v.hours} onChange={(e) => set({ hours: e.target.value })} />
            <label htmlFor={`${id}-h`}>{w.hours}</label>
            <select id={`${id}-m`} aria-label={`${w.took} ${w.minutes}`} value={v.minutes} onChange={(e) => set({ minutes: e.target.value })}>
              {MINUTE_STEPS.map((m) => <option key={m} value={m}>{m}</option>)}
            </select>
            <label htmlFor={`${id}-m`}>{w.minutes}</label>
          </span>
        </fieldset>
        <div className="log-review__field">
          <label htmlFor={`${id}-note`}>{w.note}</label>
          <textarea id={`${id}-note`} rows={2} maxLength={RECOVERY_TEXT_MAX} required={over} value={v.note}
            onChange={(e) => set({ note: e.target.value })} />
        </div>
        {error && !dayBad && <p role="alert" className="field-error">{error}</p>}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.cancel}</button>
          <button type="submit" className="btn btn--primary" disabled={busy || bad !== null}>{w.record}</button>
        </div>
      </form>
    </dialog>
  )
}

/** "기록 n건" — 누르면 시험 기록 표(시험일 · 걸린 시간 · 결과 · 개선 사항)를 창으로 연다. 보는 사람 누구나 */
export function RecoveryRecords({ tests }: { tests: RecoveryTestDto[] }) {
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  return (
    <>
      <button type="button" className="btn-link asset-recovery__records" onClick={() => ref.current?.showModal()}>{w.records(tests.length)}</button>
      <dialog ref={ref} className="log-review__dialog recovery-dialog recovery-dialog--wide" aria-labelledby={`${id}-dlg`}>
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{w.testMenu}</h2>
        <div className="recovery-dialog__scroll">
          <table className="recovery-dialog__table">
            <thead>
              <tr><th scope="col">{w.testedOn}</th><th scope="col">{w.took}</th><th scope="col">{w.result}</th><th scope="col">{w.note}</th></tr>
            </thead>
            <tbody>
              {tests.map((t, i) => (
                <tr key={`${t.testedOn}-${i}`}>
                  <td className="tnum">{showDate(t.testedOn)}</td>
                  <td className={`tnum${t.over ? ' asset-recovery__warn' : ''}`}>{t.took}</td>
                  <td>{t.over ? w.resultOver : w.resultIn}</td>
                  <td>{t.note ?? '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>{w.close}</button>
        </div>
      </dialog>
    </>
  )
}
