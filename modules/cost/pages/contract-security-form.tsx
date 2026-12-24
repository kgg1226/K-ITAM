'use client'

// 계약 상세 ⋯ "보안 조항 기록" 창(03-flows 44, 03-decisions 13-323 ① · 리뷰 R-275, 기준 그림 vendor-contracts-1222 1안).
// ⋯ 항목이 주소를 `?do=security` 로 바꾸면 이 창이 모달로 열린다(도입 보안 검토 기록 창과 같은 모양). 닫으면 그 값을 뺀 주소로 돌아간다.
// 확인일(오늘이 기본) · 결과 세그먼트(포함 · 일반 조항만 · 없음 · 해당 없음 — fieldset · legend · 라디오) · 사유(해당 없음이면 필수) · 협약서(선택).
// 서버가 같은 규칙(미래 날짜 · 사유 · 10MB · 형식)을 다시 막는다.
import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { DateInput } from '@/core/ui/date-input'
import { SECURITY_FILE_MAX_BYTES, SECURITY_MEMO_MAX, SECURITY_RESULTS, type SecurityResult } from '../rules'
import { ko } from '../locales/ko'

export function ContractSecurityForm({ contractId, today, closeHref }: { contractId: string; today: string; closeHref: string }) {
  const id = useId()
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const [day, setDay] = useState(today)
  const [result, setResult] = useState<SecurityResult | null>(null)
  const [memo, setMemo] = useState('')
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  const leave = () => router.push(closeHref, { scroll: false })
  const needReason = result === 'NOT_NEEDED'

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!day) { setError(ko.securityDayShape); return }
    if (day > today) { setError(ko.securityFuture); return }
    if (!result) { setError(ko.securityResultBad); return }
    if (needReason && memo.trim() === '') { setError(ko.securityReasonNeeded); return }
    if (file && file.size > SECURITY_FILE_MAX_BYTES) { setError(ko.securityTooBig); return }
    setBusy(true)
    setError('')
    const form = new FormData()
    form.set('checkedOn', day)
    form.set('result', result)
    if (memo.trim()) form.set('memo', memo.trim())
    if (file) form.set('file', file)
    const res = await fetch(`/api/cost/contracts/${contractId}/security`, { method: 'POST', body: form }).catch(() => null)
    setBusy(false)
    if (!res?.ok) {
      const j = res ? await res.json().catch(() => null) : null
      setError(j?.message ?? ko.securityFailed)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  return (
    // Esc · 취소로 닫히면 `close` 가 오고, 주소에서 `?do=security` 를 뺀다
    <dialog ref={ref} className="log-review__dialog contract-security-form" aria-labelledby={`${id}-t`} onClose={leave}>
      <h2 id={`${id}-t`} className="log-review__dialog-title">{ko.securityRecord}</h2>
      <form onSubmit={save} className="log-review__form" noValidate>
        <div className="log-review__field">
          <label htmlFor={`${id}-day`}>{ko.securityDay}</label>
          <DateInput id={`${id}-day`} value={day} onChange={(v) => { setDay(v); setError('') }} />
        </div>
        {/* 결과 세그먼트 — 하나만 고르는 넷을 fieldset · legend 로 묶는다(Modern Web Guidance `forms`) */}
        <fieldset className="log-review__seg-box">
          <legend>{ko.securityResultLegend}</legend>
          <div className="log-review__seg">
            {SECURITY_RESULTS.map((v) => (
              <label key={v} className={result === v ? 'log-review__opt is-on' : 'log-review__opt'}>
                <input type="radio" name="result" value={v} checked={result === v} onChange={() => { setResult(v); setError('') }} />
                <span>{ko.securityResult[v]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="log-review__field">
          <label htmlFor={`${id}-memo`}>{ko.securityMemo}</label>
          <textarea
            id={`${id}-memo`} rows={2} maxLength={SECURITY_MEMO_MAX} value={memo} required={needReason} aria-required={needReason}
            onChange={(e) => { setMemo(e.target.value); setError('') }}
          />
        </div>
        <div className="log-review__field">
          <label htmlFor={`${id}-file`}>{ko.securityFile}</label>
          <input
            id={`${id}-file`} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,application/pdf,image/png,image/jpeg"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError('') }}
          />
        </div>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.securityCancel}</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.securitySave}</button>
        </div>
      </form>
    </dialog>
  )
}
