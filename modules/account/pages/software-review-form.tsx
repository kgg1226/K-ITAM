'use client'

// 상세 머리 ⋯ "보안 검토 기록"(03-flows 35, 03-decisions 13-285 ② · 리뷰 R-239) — 머리 아래에 열리는 칸(소프트웨어 수정 칸과 같은 꼴).
// 검토일(오늘이 기본) · 결론(승인 · 조건부 · 보류, 하나만 고르는 버튼 묶음 — 정기 점검 완료 기록과 같은 모양) · 문서(선택).
// 저장하면 새 기록이 생긴다 — 지난 기록은 고치지 않는다. 서버가 같은 규칙(미래 날짜 · 10MB)을 다시 막는다.
import { useId, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { DateInput } from '@/core/ui/date-input'
import { ko } from '../locales/ko'

const RESULTS = ['APPROVED', 'CONDITIONAL', 'ON_HOLD'] as const
const MAX = 10 * 1024 * 1024

export function SoftwareReviewForm({ softwareId, today, closeHref }: { softwareId: string; today: string; closeHref: string }) {
  const id = useId()
  const router = useRouter()
  const [day, setDay] = useState(today)
  const [result, setResult] = useState<(typeof RESULTS)[number] | null>(null)
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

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
    router.push(closeHref, { scroll: false })
    router.refresh()
  }

  return (
    <section className="card software-edit sw-review-form" aria-labelledby={`${id}-t`}>
      <h2 id={`${id}-t`}>{ko.swReviewRecord}</h2>
      <form onSubmit={save} noValidate>
        <div className="sw-review-form__grid">
          <label htmlFor={`${id}-day`}>{ko.swReviewDay}</label>
          <DateInput id={`${id}-day`} value={day} onChange={(v) => { setDay(v); setError('') }} />
          {/* 하나만 고르는 결론 셋 — fieldset · legend 로 묶는다(Modern Web Guidance `forms`) */}
          <fieldset className="log-review__seg-box sw-review-form__result">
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
          <label htmlFor={`${id}-file`}>{ko.swReviewFile}</label>
          <input
            id={`${id}-file`} type="file" accept=".pdf,.png,.jpg,.jpeg,.docx,.xlsx,application/pdf,image/png,image/jpeg"
            onChange={(e) => { setFile(e.target.files?.[0] ?? null); setError('') }}
          />
        </div>
        {error && <p role="alert" className="field-error">{error}</p>}
        <div className="contract__actions-row">
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.swReviewSave}</button>
          <Link className="btn" href={closeHref} scroll={false}>{ko.swReviewCancel}</Link>
        </div>
      </form>
    </section>
  )
}
