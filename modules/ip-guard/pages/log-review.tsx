'use client'

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { showDate } from '@/core/ui/date'
import type { LogReviewDto } from '../dto'
import { LOG_REVIEW_MEMO_MAX, monthNumber, reviewMemoError, type LogReviewResult } from '../rules'
import { ko } from '../locales/ko'

const RESULTS: LogReviewResult[] = ['OK', 'ISSUE']

/**
 * 로그인 이력 상단의 점검 한 줄(screens "로그인 이력" 점검 한 줄, 03-flows 25, 03-decisions 13-241, 기준 그림 `log-review-1215/`).
 * 점검 전 "n월분 점검 · 미완료" + 버튼, 점검 뒤 "n월분 점검 · yyyy/mm/dd · 결과 · 점검자"(이상 있음이면 결과만 주황).
 * 버튼은 네이티브 `<dialog>` 를 `showModal()` 로 연다 — 바탕 막기 · 초점 가두기 · Esc · 닫은 뒤 초점 돌려주기는 브라우저가 한다
 * (Modern Web Guidance `dialog`). 점검일 · 점검자는 자동이고, 저장한 기록은 고칠 수 없어 저장 뒤에는 버튼이 없다.
 */
export function LogReviewLine({ data, today, me }: { data: LogReviewDto; today: string; me: string }) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [result, setResult] = useState<LogReviewResult>('OK')
  const [memo, setMemo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const n = monthNumber(data.month)

  function open() {
    setResult('OK'); setMemo(''); setError('')
    ref.current?.showModal()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const bad = reviewMemoError(result, memo)
    if (bad) { setError(bad === 'required' ? ko.reviewMemoRequired : ko.reviewMemoTooLong); return }
    setBusy(true); setError('')
    const res = await fetch('/api/ip-guard/log-review', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ result, memo }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError((j.message as string | undefined) ?? ko.failed)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  const r = data.review
  return (
    <section className="log-review" aria-labelledby={`${id}-title`}>
      <p className="log-review__line">
        <b id={`${id}-title`} className="log-review__title">{ko.reviewTitle}</b>
        <span className="log-review__state">
          {ko.reviewMonth(n)}
          {r ? (
            <>
              {' · '}<span className="num">{showDate(r.reviewedAt)}</span>
              {' · '}<span className={r.result === 'ISSUE' ? 'log-review__issue' : undefined}>{ko.logReviewResult[r.result]}</span>
              {' · '}{r.reviewer}
            </>
          ) : <>{' · '}{ko.reviewPending}</>}
        </span>
      </p>
      {!r && (
        <button type="button" className="btn btn--primary btn--sm log-review__open" aria-haspopup="dialog" onClick={open}>{ko.reviewOpen}</button>
      )}

      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-dlg`}>
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{ko.reviewDialogTitle(n)}</h2>
        <p className="log-review__auto">{ko.reviewAuto(showDate(today), me)}</p>
        {/* 빈 메모 알림은 이 화면의 문구로 한다 — 브라우저 말풍선 대신(noValidate, 로그인 폼과 같음). required 는 의미로 남긴다(R-181) */}
        <form onSubmit={save} className="log-review__form" noValidate>
          <fieldset className="log-review__seg-box">
            <legend>{ko.reviewResultLabel}</legend>
            <div className="log-review__seg">
              {RESULTS.map((v) => (
                <label key={v} className={result === v ? 'log-review__opt is-on' : 'log-review__opt'}>
                  <input type="radio" name="result" value={v} checked={result === v} onChange={() => setResult(v)} autoFocus={v === 'OK'} />
                  <span>{ko.logReviewResult[v]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="log-review__field" htmlFor={`${id}-memo`}>
            {ko.reviewMemoLabel}
            <textarea
              id={`${id}-memo`} name="memo" rows={3} maxLength={LOG_REVIEW_MEMO_MAX} value={memo}
              placeholder={ko.reviewMemoPlaceholder} required={result === 'ISSUE'}
              aria-invalid={error === ko.reviewMemoRequired || undefined}
              aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => { setMemo(e.target.value); if (error) setError('') }}
            />
          </label>
          {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.reviewCancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy}>{ko.reviewSave}</button>
          </div>
        </form>
      </dialog>
    </section>
  )
}
