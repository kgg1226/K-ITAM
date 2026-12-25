'use client'

import { Fragment, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { showDate } from '@/core/ui/date'
import { CHECK_MEMO_MAX, checkMemoError, type CheckResult } from '@/core/domain/periodic-check'
import { common } from '@/core/locales/ko'
import { PersonPick, type PickPerson } from './person-pick'

const RESULTS: CheckResult[] = ['OK', 'ISSUE']

/**
 * 점검 기록 버튼과 작은 창 — 로그인 이력 점검 한 줄(03-flows 25, ip-guard)과 정기 점검 탭(03-flows 26, core)이 같은 창을 쓴다
 * (03-decisions 13-249 ④ "로그 점검과 같은 형태"). 결과 두 값 + 메모(이상 있음이면 필수), 점검일 · 점검자는 자동이라 글로만 보인다.
 * 네이티브 `<dialog>` 를 `showModal()` 로 연다 — 바탕 막기 · 초점 가두기 · Esc · 닫은 뒤 초점 돌려주기는 브라우저가 한다
 * (Modern Web Guidance `dialog`). 빈 메모 알림은 이 화면의 문구로 한다(`noValidate` — R-181).
 */
/** 자동 표의 칸 하나 — 조각을 `sep` 로 잇고, `warn` 조각만 주황 */
/** `href` 가 있으면 그 조각이 링크(설치 위치 현행화 "위치 미지정 n" → 거른 자산 목록, 리뷰 R-268) */
/** `newTab` 이면 새 창(직무 분리 보완 검토 "보기 →", 13-356 · 리뷰 R-270) */
export type AutoCell = { parts: { text: string; warn?: boolean; href?: string; newTab?: boolean }[]; sep?: string; mono?: boolean }

/** 자산마다 결과를 받는 표의 한 줄(03-flows 26 "보안시스템 정책 검토 줄" · "보호설비 점검 줄") — `kind` · `kindTitle` 은 종류 칸과 그 title(13-317 · 리뷰 R-269) */
// `user` 는 인터넷 접속 통제 확인(03-flows 26 · R-274)의 사용자 칸 — 화면에만 보이고 기록에 남지 않는다
export type ItemRow = { assetId: string; assetNo: string; name: string; kind?: string; kindTitle?: string; user?: string }

type ItemState = { result: CheckResult; memo: string }

/**
 * 뒤 조각 숫자를 누르면 값 줄 바로 아래 펼칠 사람 목록 — 인터넷 접속 통제 확인의 "단말 없음 k명"(03-flows 26, 13-358).
 * 줄이 없으면 숫자는 누를 수 없는 일반 글자. 이름은 임직원 상세 새 탭
 */
export type AutoPeople = { caption: string; head: [string, string, string]; rows: { key: string; name: string; href: string; org: string; reason: string }[] }

export function CheckRecord({ label, buttonClass, title, today, me, url, body, resultWords, autoWords, autoLine, autoText, fileLink, autoTable, itemTable, reviewer, lockIssue, memoLabel }: {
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
  autoLine?: { label?: string; value: string; warn?: boolean; title?: string; tail?: { label: string; value: string; warn: boolean; people?: AutoPeople } }
  /** 자동 입력 줄 아래의 읽기 전용 글 한 줄(고정폭 아님) — 직무 분리 보완 검토(13-318 · 리뷰 R-270)의 "최고 관리자 n명 · 2026년 하반기" */
  autoText?: string
  /** 자동 입력 줄 아래의 내려받기 링크 한 줄 — 주요 직무자 재검토(03-flows 26, 13-301 · 리뷰 R-255)의 "주요 직무자 명단 내려받기" */
  fileLink?: { label: string; href: string }
  /**
   * 자동 입력 줄 아래의 읽기 전용 표 — 공개 서버 점검(03-flows 26, 13-319 ④ · 리뷰 R-271)의 "자산 · 공인 IP · 열린 포트 · 판정 시각".
   * 칸마다 `warn` 이면 그 칸만 주황. `more` 는 표 아래 "외 n대" 같은 한 줄
   */
  autoTable?: { caption: string; head: string[]; rows: { cells: AutoCell[] }[]; more?: string }
  /**
   * 자동 입력 줄 아래 자산마다 결과를 받는 표 — 보안시스템 정책 검토(03-flows 26, 13-314 · 리뷰 R-266). 줄마다 이상 유무 · 메모(이상 있음이면 필수),
   * 한 줄이라도 이상 있음이면 위 결과가 이상 있음으로 잠긴다. 저장 때 `items` 로 함께 보낸다
   */
  itemTable?: { rows: ItemRow[]; caption?: string; nameHead?: string; kindHead?: string }
  /**
   * 결과 위 검토자 선택 칸 — 직무 분리 보완 검토(03-flows 26, 13-318 ② · 리뷰 R-270). 재직 · 휴직 임직원 "이름 · 소속", 필수.
   * `me` 는 기록하는 본인이라 고를 수 없다(사유는 title). `value` 는 미리 선택할 사람. 저장 때 `reviewerId` 로 보낸다
   */
  reviewer?: { source: string; value: PickPerson | null; me: string | null }
  /**
   * 결과를 이상 있음으로 잠그고 메모를 필수로 — 사고 대응 모의훈련(03-flows 26 · 13-343 ④ · 리뷰 R-289)의 "올해 훈련 기록 없음". 값은 잠긴 결과 칸의 title.
   * 서버도 같은 판정을 한다
   */
  lockIssue?: string
  /** 메모 칸 이름 — 비우면 "메모". 사고 대응 모의훈련은 "개선 사항" */
  memoLabel?: string
}) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [result, setResult] = useState<CheckResult>('OK')
  const [memo, setMemo] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [items, setItems] = useState<Record<string, ItemState>>({})
  const [reviewerId, setReviewerId] = useState(reviewer?.value?.id ?? '')
  const [peopleOpen, setPeopleOpen] = useState(false)
  /** 창을 열 때마다 검토자 칸을 미리 선택한 사람으로 다시 그린다 */
  const [openKey, setOpenKey] = useState(0)
  const people = autoLine?.tail?.people && autoLine.tail.people.rows.length > 0 ? autoLine.tail.people : null
  const itemOf = (assetId: string): ItemState => items[assetId] ?? { result: 'OK', memo: '' }
  const locked = !!itemTable && itemTable.rows.some((r) => itemOf(r.assetId).result === 'ISSUE')
  // 종류 열 — 보호설비 점검(13-317 · 리뷰 R-269)처럼 줄에 종류가 있을 때만
  const withKind = !!itemTable && itemTable.rows.some((r) => r.kind !== undefined)
  const withUser = !!itemTable && itemTable.rows.some((r) => r.user !== undefined)
  const forced = !!lockIssue
  const shown: CheckResult = locked || forced ? 'ISSUE' : result
  const setItem = (assetId: string, v: Partial<ItemState>) => {
    setItems((cur) => ({ ...cur, [assetId]: { ...(cur[assetId] ?? { result: 'OK', memo: '' }), ...v } }))
    if (error) setError('')
  }

  function open() {
    setResult('OK'); setMemo(''); setError(''); setItems({}); setReviewerId(reviewer?.value?.id ?? ''); setPeopleOpen(false); setOpenKey((k) => k + 1)
    ref.current?.showModal()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (itemTable) {
      for (const r of itemTable.rows) {
        const it = itemOf(r.assetId)
        const why = checkMemoError(it.result, it.memo)
        if (why) { setError(why === 'required' ? common.checks.securityTable.memoRequired(r.assetNo) : common.reviewMemoTooLong); return }
      }
    }
    if (reviewer && !reviewerId) { setError(common.checks.segregation.reviewerRequired); return }
    // 줄에서 정해진 이상 있음은 위 메모를 묻지 않는다 — 줄 메모가 근거(03-flows 26)
    const bad = checkMemoError(forced ? 'ISSUE' : locked ? 'OK' : result, memo)
    if (bad) { setError(bad === 'required' ? common.reviewMemoRequired : common.reviewMemoTooLong); return }
    setBusy(true); setError('')
    const sent = {
      ...(itemTable ? { items: itemTable.rows.map((r) => ({ assetId: r.assetId, ...itemOf(r.assetId) })) } : {}),
      ...(reviewer ? { reviewerId } : {}),
    }
    const res = await fetch(url, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...body, result: shown, memo, ...sent }),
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
            {autoLine.label && <>{autoLine.label}{' '}</>}
            <span className={autoLine.warn ? 'log-review__auto-val is-warn' : 'log-review__auto-val'} title={autoLine.title}>{autoLine.value}</span>
            {/* 뒤 조각만 주황 — 인터넷 접속 통제 확인의 " · 단말 없음 k명" 에서 k 만(03-flows 26 · R-274) */}
            {autoLine.tail && <> · {autoLine.tail.label}{' '}{people
              // 숫자 자체가 펼침 조작(13-358 ①) — 밑줄 · ▸/▾ · aria-expanded, 처음엔 접힘
              ? (
                <button
                  type="button" className={autoLine.tail.warn ? 'log-review__auto-toggle is-warn' : 'log-review__auto-toggle'}
                  aria-expanded={peopleOpen} aria-controls={`${id}-people`} onClick={() => setPeopleOpen((v) => !v)}
                >{autoLine.tail.value}<span aria-hidden="true" className="log-review__auto-caret">{peopleOpen ? '▾' : '▸'}</span></button>
              )
              : <span className={autoLine.tail.warn ? 'log-review__auto-val is-warn' : 'log-review__auto-val'}>{autoLine.tail.value}</span>}</>}
          </p>
        )}
        {people && (
          <div id={`${id}-people`} hidden={!peopleOpen} className="log-review__auto-table log-review__people" tabIndex={0} role="region" aria-labelledby={`${id}-people-cap`}>
            <table>
              <caption id={`${id}-people-cap`} className="sr-only">{people.caption}</caption>
              <thead><tr>{people.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {people.rows.map((r) => (
                  <tr key={r.key}>
                    <td><a href={r.href} target="_blank" rel="noopener">{r.name}</a></td>
                    <td>{r.org}</td>
                    <td><span className="tag">{r.reason}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {autoText && <p className="log-review__auto log-review__auto-line">{autoText}</p>}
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
                          <Fragment key={k}>{k > 0 && (c.sep ?? '')}{x.href
                            ? <a href={x.href} className={x.warn ? 'is-warn' : undefined} {...(x.newTab ? { target: '_blank', rel: 'noopener' } : {})}>{x.text}</a>
                            : x.warn ? <span className="is-warn">{x.text}</span> : x.text}</Fragment>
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
          {itemTable && (
            <div className="log-review__auto-table log-review__items" tabIndex={0} role="region" aria-labelledby={`${id}-item-cap`}>
              <table>
                <caption id={`${id}-item-cap`} className="sr-only">{itemTable.caption ?? common.checks.securityTable.caption}</caption>
                <thead>
                  <tr>
                    <th scope="col">{common.checks.securityTable.assetNo}</th>
                    <th scope="col">{itemTable.nameHead ?? common.checks.securityTable.name}</th>
                    {withUser && <th scope="col">{common.checks.internetTable.user}</th>}
                    {withKind && <th scope="col">{itemTable.kindHead ?? common.checks.protectiveTable.kind}</th>}
                    <th scope="col">{common.checks.securityTable.result}</th>
                    <th scope="col">{common.checks.securityTable.memo}</th>
                  </tr>
                </thead>
                <tbody>
                  {itemTable.rows.map((r) => {
                    const it = itemOf(r.assetId)
                    return (
                      <tr key={r.assetId} data-asset={r.assetNo}>
                        <td className="mono">{r.assetNo}</td>
                        <td>{r.name}</td>
                        {withUser && <td>{r.user ?? '—'}</td>}
                        {withKind && <td title={r.kindTitle}>{r.kind ?? '—'}</td>}
                        <td>
                          <div className="log-review__seg log-review__seg--sm" role="radiogroup" aria-label={`${r.assetNo} ${common.checks.securityTable.result}`}>
                            {RESULTS.map((v) => (
                              <label key={v} className={it.result === v ? 'log-review__opt is-on' : 'log-review__opt'}>
                                <input type="radio" name={`item-${r.assetId}`} value={v} checked={it.result === v} onChange={() => setItem(r.assetId, { result: v })} />
                                <span>{(resultWords ?? common.logReviewResult)[v]}</span>
                              </label>
                            ))}
                          </div>
                        </td>
                        <td>
                          <input
                            type="text" className="log-review__item-memo" maxLength={CHECK_MEMO_MAX} value={it.memo}
                            aria-label={common.checks.securityTable.memoLabel(r.assetNo)} required={it.result === 'ISSUE'}
                            onChange={(e) => setItem(r.assetId, { memo: e.target.value })}
                          />
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          )}
          <fieldset className="log-review__seg-box" disabled={locked || forced} title={forced ? lockIssue : locked ? common.checks.securityTable.locked : undefined}>
            <legend>{common.reviewResultLabel}</legend>
            <div className="log-review__seg">
              {RESULTS.map((v) => (
                <label key={v} className={shown === v ? 'log-review__opt is-on' : 'log-review__opt'}>
                  <input type="radio" name="result" value={v} checked={shown === v} onChange={() => setResult(v)} autoFocus={v === 'OK'} />
                  <span>{(resultWords ?? common.logReviewResult)[v]}</span>
                </label>
              ))}
            </div>
          </fieldset>
          {reviewer && (
            <div className="log-review__field">
              <label htmlFor={`${id}-reviewer`}>{common.checks.segregation.reviewer}</label>
              <PersonPick
                key={`${openKey}-reviewer`} id={`${id}-reviewer`} source={reviewer.source} value={reviewer.value}
                skip={reviewer.me ? [reviewer.me] : []} required label={common.checks.segregation.reviewer} emptyLabel={common.checks.segregation.reviewerNone}
                describedBy={error ? `${id}-err` : undefined}
                onChange={(p) => { setReviewerId(p?.id ?? ''); if (error) setError('') }}
              />
            </div>
          )}
          <label className="log-review__field" htmlFor={`${id}-memo`}>
            {memoLabel ?? common.reviewMemoLabel}
            <textarea
              id={`${id}-memo`} name="memo" rows={3} maxLength={CHECK_MEMO_MAX} value={memo}
              placeholder={common.reviewMemoPlaceholder} required={forced || (!locked && result === 'ISSUE')}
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
