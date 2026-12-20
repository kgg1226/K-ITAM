'use client'

// 상세 머리 ⋯ "보안 검토 기록" 창(03-flows 35, 03-decisions 13-285 ② · 리뷰 R-239, 기준 그림 saas-review-1218 1안).
// ⋯ 항목이 주소를 `?do=review` 로 바꾸면 이 창이 모달로 열린다(정기 점검 완료 기록 창과 같은 모양). 닫으면 그 값을 뺀 주소로 돌아간다.
// 검토일(오늘이 기본) · 결론 세그먼트(승인 · 조건부 · 보류 — fieldset · legend · 라디오) · 문서(선택). 저장하면 새 기록이 생긴다.
// 서버가 같은 규칙(미래 날짜 · 10MB)을 다시 막는다.
import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { DateInput } from '@/core/ui/date-input'
import { ko } from '../locales/ko'

const RESULTS = ['APPROVED', 'CONDITIONAL', 'ON_HOLD'] as const
const MAX = 10 * 1024 * 1024

export function SoftwareReviewForm({ softwareId, today, closeHref }: { softwareId: string; today: string; closeHref: string }) {
  const id = useId()
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const [day, setDay] = useState(today)
  const [result, setResult] = useState<(typeof RESULTS)[number] | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    const d = ref.current
    if (d && !d.open) d.showModal()
  }, [])

  const leave = () => router.push(closeHref, { scroll: false })

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!day) { setError(ko.reviewDayShape); return }
    if (day > today) { setError(ko.reviewFuture); return }
    if (!result) { setError(ko.reviewNeedResult); return }
    if (file && file.size > MAX) { setError(ko.reviewTooBig); return }
    setBusy(true)
    setError('')
    const form = new FormData()
    form.set('reviewedOn', day)
    form.set('result', result)
    if (file) form.set('file', file)
    const res = await fetch(`/api/account/software/${softwareId}/reviews`, { method: 'POST', body: form }).catch(() => null)
    setBusy(false)
    if (!res?.ok) {
      const j = res ? await res.json().catch(() => null) : null
      setError(j?.message ?? ko.failed)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  return (
    // Esc · 취소로 닫히면 `close` 가 오고, 주소에서 `?do=review` 를 뺀다
    <dialog ref={ref} className="log-review__dialog sw-review-form" aria-labelledby={`${id}-t`} onClose={leave}>
      <h2 id={`${id}-t`} className="log-review__dialog-title">{ko.swReviewRecord}</h2>
      <form onSubmit={save} className="log-review__form" noValidate>
        <div className="log-review__field">
          <label htmlFor={`${id}-day`}>{ko.swReviewDay}</label>
          <DateInput id={`${id}-day`} value={day} onChange={(v) => { setDay(v); setError('') }} />
        </div>
        {/* 결론 세그먼트 — 하나만 고르는 셋을 fieldset · legend 로 묶는다(Modern Web Guidance `forms`) */}
        <fieldset className="log-review__seg-box">
          <legend>{ko.swReviewConclusion}</legend>
          <div className="log-review__seg">
            {RESULTS.map((v) => (
              <label key={v} className={result === v ? 'log-review__opt is-on' : 'log-review__opt'}>
                <input type="radio" name="result" value={v} checked={result === v} onChange={() => { setResult(v); setError('') }} />
                <span>{ko.swReviewResult[v]}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <div className="log-review__field">
          <label htmlFor={`${id}-file`}>{ko.swReviewFile}</label>
          <input
            id={`${id}-file`} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,application/pdf,image/png,image/jpeg"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError('') }}
          />
        </div>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.swReviewCancel}</button>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.swReviewSave}</button>
        </div>
      </form>
    </dialog>
  )
}
