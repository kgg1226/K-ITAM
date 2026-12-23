'use client'

import { Fragment, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { showDate } from '@/core/ui/date'
import { CHECK_MEMO_MAX, checkMemoError, type CheckResult } from '@/core/domain/periodic-check'
import { common } from '@/core/locales/ko'

const RESULTS: CheckResult[] = ['OK', 'ISSUE']

/**
 * 점검 기록 버튼과 작은 창 — 로그인 이력 점검 한 줄(03-flows 25, ip-guard)과 정기 점검 탭(03-flows 26, core)이 같은 창을 쓴다
 * (03-decisions 13-249 ④ "로그 점검과 같은 형태"). 결과 두 값 + 메모(이상 있음이면 필수), 점검일 · 점검자는 자동이라 글로만 보인다.
 * 네이티브 `<dialog>` 를 `showModal()` 로 연다 — 바탕 막기 · 초점 가두기 · Esc · 닫은 뒤 초점 돌려주기는 브라우저가 한다
 * (Modern Web Guidance `dialog`). 빈 메모 알림은 이 화면의 문구로 한다(`noValidate` — R-181).
 */
/** 자동 표의 칸 하나 — 조각을 `sep` 로 잇고, `warn` 조각만 주황 */
export type AutoCell = { parts: { text: string; warn?: boolean }[]; sep?: string; mono?: boolean }

export function CheckRecord({ label, buttonClass, title, today, me, url, body, resultWords, autoWords, autoLine, fileLink, autoTable }: {
  /** 창을 여는 버튼의 글 */
  label: string
  buttonClass: string
  /** 창 제목 */
  title: string
  /** 한국 날짜 `YYYY-MM-DD` — 점검일(자동) */
  today: string
  me: string
  /** 저장할 곳과 결과 · 메모 밖에 함께 보낼 값 */
  url: string
  body?: Record<string, string>
  /** 결과 두 값의 말 — 비우면 "이상 없음 · 이상 있음". 접속 위치 확인(03-flows 30)은 "업무 승인됨 · 이상 있음" */
  resultWords?: Record<CheckResult, string>
  /** 자동 입력 줄의 말 — 비우면 "점검일 · 점검자". 접속 위치 확인은 "확인일 · 확인자" */
  autoWords?: (day: string, who: string) => string
  /**
   * 자동 입력 줄 아래의 읽기 전용 한 줄 — 서버 OS 업데이트(03-flows 26, 13-312 · 리뷰 R-264)의 "적용 결과(자동) 이전 판 → 새 판 · 성공".
   * 값은 고정폭. `warn` 이면 값이 주황 — "적용 기록 없음" 만(13-312 ②)
   */
  autoLine?: { label: string; value: string; warn?: boolean }
  /** 자동 입력 줄 아래의 내려받기 링크 한 줄 — 주요 직무자 재검토(03-flows 26, 13-301 · 리뷰 R-255)의 "주요 직무자 명단 내려받기" */
  fileLink?: { label: string; href: string }
  /**
   * 자동 입력 줄 아래의 읽기 전용 표 — 공개 서버 점검(03-flows 26, 13-319 ④ · 리뷰 R-271)의 "자산 · 공인 IP · 열린 포트 · 판정 시각".
   * 칸마다 `warn` 이면 그 칸만 주황. `more` 는 표 아래 "외 n대" 같은 한 줄
   */
  autoTable?: { caption: string; head: string[]; rows: { cells: AutoCell[] }[]; more?: string }
}) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [result, setResult] = useState<CheckResult>('OK')
  const [memo, setMemo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  function open() {
    setResult('OK'); setMemo(''); setError('')
    ref.current?.showModal()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    const bad = checkMemoError(result, memo)
    if (bad) { setError(bad === 'required' ? common.reviewMemoRequired : common.reviewMemoTooLong); return }
    setBusy(true); setError('')
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, result, memo }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: common.failed }))
      setError((j.message as string | undefined) ?? common.failed)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  return (
    <>
      <button type="button" className={buttonClass} aria-haspopup="dialog" onClick={open}>{label}</button>
      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-dlg`}>
        <h2 id={`${id}-dlg`} className="log-review__dialog-title">{title}</h2>
        <p className="log-review__auto">{(autoWords ?? common.reviewAuto)(showDate(today), me)}</p>
        {autoLine && (
          <p className="log-review__auto log-review__auto-line">
            {autoLine.label}{' '}
            <span className={autoLine.warn ? 'log-review__auto-val is-warn' : 'log-review__auto-val'}>{autoLine.value}</span>
          </p>
        )}
        {fileLink && (
          <p className="log-review__auto log-review__auto-line"><a href={fileLink.href} download>{fileLink.label}</a></p>
        )}
        {autoTable && (
          // 넘치면 스크롤되는 표 — 키보드로도 스크롤하도록 tabindex · 이름 있는 영역(Modern Web Guidance responsive-table)
          <div className="log-review__auto-table" tabIndex={0} role="region" aria-labelledby={`${id}-auto-cap`}>
            <table>
              <caption id={`${id}-auto-cap`} className="sr-only">{autoTable.caption}</caption>
              <thead><tr>{autoTable.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {autoTable.rows.map((r, i) => (
                  <tr key={i}>
                    {r.cells.map((c, j) => (
                      <td key={j} className={c.mono ? 'mono' : undefined}>
                        {/* 조각마다 주황 — 칸 전체가 아니라 그 값만(관리 · DB 포트) */}
                        {c.parts.map((x, k) => (
                          <Fragment key={k}>{k > 0 && (c.sep ?? '')}{x.warn ? <span className="is-warn">{x.text}</span> : x.text}</Fragment>
                        ))}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
            {autoTable.more && <p className="log-review__auto">{autoTable.more}</p>}
          </div>
        )}
        <form onSubmit={save} className="log-review__form" noValidate>
          <fieldset className="log-review__seg-box">
            <legend>{common.reviewResultLabel}</legend>
            <div className="log-review__seg">
              {RESULTS.map((v) => (
                <label key={v} className={result === v ? 'log-review__opt is-on' : 'log-review__opt'}>
                  <input type="radio" name="result" value={v} checked={result === v} onChange={() => setResult(v)} autoFocus={v === 'OK'} />
                  <span>{(resultWords ?? common.logReviewResult)[v]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          <label className="log-review__field" htmlFor={`${id}-memo`}>
            {common.reviewMemoLabel}
            <textarea
              id={`${id}-memo`} name="memo" rows={3} maxLength={CHECK_MEMO_MAX} value={memo}
              placeholder={common.reviewMemoPlaceholder} required={result === 'ISSUE'}
              aria-invalid={error === common.reviewMemoRequired || undefined}
              aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => { setMemo(e.target.value); if (error) setError('') }}
            />
          </label>
          {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{common.reviewCancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy}>{common.reviewSave}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
