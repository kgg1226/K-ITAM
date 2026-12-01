'use client'

import { useEffect, useId, useState, type FormEvent } from 'react'
import { useRouter } from 'next/navigation'
import { showDate } from '@/core/ui/date'
import { PersonSub } from '@/core/ui/person-sub'
import { reportFlags } from '@/core/domain/report-flags'
import type { FeedbackBundleDto, FeedbackDetailDto, FeedbackPreviewDto, FeedbackRegisterDto } from '../dto'
import { ko } from '../locales/ko'
import { FEEDBACK_STATUSES, LIMITS, canGoPublic, guideRepo, type FeedbackStatus, type RepoState } from '../rules'

type Sent = { ok: true; data: unknown } | { ok: false; message: string }

async function send(url: string, method: string, body?: unknown): Promise<Sent> {
  try {
    const res = await fetch(url, {
      method,
      headers: body === undefined ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
    const data = (await res.json().catch(() => ({}))) as { message?: string }
    return res.ok ? { ok: true, data } : { ok: false, message: data.message ?? ko.failed }
  } catch {
    return { ok: false, message: ko.failed }
  }
}

/**
 * 의견 하나(screens "의견함" 의견 상세, 그림 U8 ② ③ ④ ⑥). 상태 바꾸기 · Git 작업 미리보기와 확인 · 이슈 주소.
 * 미리보기의 제목 · 본문은 **서버가 거른 글**이다 — 원장의 거름 목록은 이 화면에 오지 않는다(03-decisions 13-111).
 * 확인하면 서버가 다시 거른 주소를 돌려주고, 화면은 그 주소만 새 창으로 연다(`noopener`).
 * 미리보기의 글이 검사(13-130 ②)에 걸리면 격리 안내 한 줄 — 고칠 때마다 같은 함수로 다시 본다(막지 않음, 13-130 ①).
 * 비슷한 묶음을 고르면 확인 때 서버가 본문 끝에 `묶음: #n` 을 붙인다(13-131 ③).
 */
export function FeedbackDetail({ item, repoState, repo, statusTone, locale }: {
  item: FeedbackDetailDto
  repoState: RepoState
  /** 안내 줄에 보일 제보 저장소(13-146) — 단추가 열릴 때만 값이 있다 */
  repo: string | null
  statusTone: Record<FeedbackStatus, string>
  /** 적은 사람 보조 글의 조직 링크 언어(리뷰 R-57) */
  locale?: string
}) {
  const router = useRouter()
  const id = useId()
  const api = `/api/feedback/${item.id}`
  const pub = canGoPublic(item.kind)
  const repoReady = repoState === 'READY'
  const noRepo = repoState === 'OFF' ? ko.gitOff : ko.gitNoRepo
  // GitHub 로 넘어가기 전 안내 줄(13-146) — 단추가 잠기면 없다(잠긴 까닭 줄만)
  const guide = guideRepo(repoState, repo)

  const [status, setStatus] = useState<FeedbackStatus>(item.status)
  const [reason, setReason] = useState(item.rejectReason ?? '')
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null)

  const [preview, setPreview] = useState<FeedbackPreviewDto | null>(null)
  const [pTitle, setPTitle] = useState('')
  const [pBody, setPBody] = useState('')
  const [gitErr, setGitErr] = useState<string | null>(null)
  const [opened, setOpened] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [bundle, setBundle] = useState<number | null>(null)
  // 격리 안내(13-130 ①) — 서버와 제보 저장소가 쓰는 같은 검사 함수. 타이핑마다 다시 보지만 읽어 주지는 않는다(설명으로 이어 둠)
  const isolated = preview !== null && reportFlags(pTitle, pBody).length > 0

  // 묶음 현황(13-131 ②) — 이슈 주소가 있을 때만 서버에 묻는다. 실패하면 아무것도 보이지 않는다
  const [bundleStatus, setBundleStatus] = useState<FeedbackBundleDto>(null)
  useEffect(() => {
    if (!pub || !repoReady || !item.issueUrl) return
    const ctrl = new AbortController()
    fetch(`${api}/bundle`, { signal: ctrl.signal })
      .then((r) => (r.ok ? (r.json() as Promise<FeedbackBundleDto>) : null))
      .then((b) => setBundleStatus(b))
      .catch(() => setBundleStatus(null))
    return () => ctrl.abort()
  }, [api, pub, repoReady, item.issueUrl])

  const [issue, setIssue] = useState(item.issueUrl ?? '')
  const [issueMsg, setIssueMsg] = useState<{ ok: boolean; text: string } | null>(null)

  async function saveStatus(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const r = await send(`${api}/status`, 'PATCH', { version: item.version, status, rejectReason: status === 'REJECTED' ? reason : null })
    setBusy(false)
    setStatusMsg(r.ok ? { ok: true, text: ko.changeSaved } : { ok: false, text: r.message })
    if (r.ok) router.refresh()
  }

  async function openPreview() {
    setBusy(true)
    setGitErr(null)
    setOpened(null)
    const r = await send(`${api}/preview`, 'POST')
    setBusy(false)
    if (!r.ok) { setGitErr(r.message); return }
    const p = r.data as FeedbackPreviewDto
    setPreview(p)
    setPTitle(p.title)
    setPBody(p.body)
    setBundle(null)
  }

  async function confirmOpen() {
    setBusy(true)
    setGitErr(null)
    const r = await send(`${api}/register`, 'POST', { version: item.version, title: pTitle, body: pBody, bundle })
    setBusy(false)
    if (!r.ok) { setGitErr(r.message); return }
    const { url } = r.data as FeedbackRegisterDto
    // noopener 라 돌아오는 창 핸들이 없다 — 열렸는지 알 수 없으므로 아래에 같은 주소의 링크를 함께 둔다
    window.open(url, '_blank', 'noopener,noreferrer')
    setOpened(url)
    setPreview(null)
    router.refresh()
  }

  async function saveIssue(e: FormEvent) {
    e.preventDefault()
    setBusy(true)
    const r = await send(`${api}/issue`, 'PUT', { version: item.version, issueUrl: issue.trim() || null })
    setBusy(false)
    setIssueMsg(r.ok ? { ok: true, text: ko.changeSaved } : { ok: false, text: r.message })
    if (r.ok) router.refresh()
  }

  const statuses = FEEDBACK_STATUSES.filter((s) => pub || s !== 'GIT_REGISTERED')

  return (
    <article className="card fb-detail" aria-labelledby={`${id}-h`}>
      <header className="fb-detail__head">
        <h2 id={`${id}-h`}>{item.title}</h2>
        <span className={statusTone[item.status]}>{ko.status[item.status]}</span>
      </header>
      <p className="fb-detail__meta">
        <span className={item.kind === 'SECURITY' ? 'fb-detail__kind fb-detail__kind--security' : 'fb-detail__kind'}>{ko.kind[item.kind]}</span>
        {' · '}{ko.detailNo(item.no)}{' · '}{ko.writtenAt} {showDate(item.createdAt, { time: true })}
        {' · '}{ko.writer} {item.writerName ?? '—'}({item.writerJob ?? ko.noJob})
        {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — "이름(직무)" 한 덩어리 뒤에 */}
        {item.writerSub && <PersonSub {...item.writerSub} locale={locale} />}
      </p>
      <dl className="fb-detail__body">
        <dt>{ko.screen}</dt>
        <dd>{item.screenPath ? <code>{item.screenPath}</code> : ko.noScreen}</dd>
        <dt>{ko.happened}</dt>
        <dd className="fb-detail__text">{item.happened}</dd>
        <dt>{ko.expected}</dt>
        <dd className="fb-detail__text">{item.expected ?? ko.noExpected}</dd>
      </dl>

      <div className="fb-detail__grid">
        <form className="fb-detail__status" onSubmit={saveStatus}>
          <label htmlFor={`${id}-status`}>{ko.statusLabel}</label>
          <div className="fb-detail__row">
            <select id={`${id}-status`} value={status} onChange={(e) => setStatus(e.target.value as FeedbackStatus)}>
              {statuses.map((s) => <option key={s} value={s}>{ko.status[s]}</option>)}
            </select>
            <button type="submit" className="btn btn--primary" disabled={busy}>{ko.save}</button>
          </div>
          {status === 'REJECTED' && (
            <label className="fb-field">
              <span>{ko.rejectReason}</span>
              <textarea
                required rows={2} maxLength={LIMITS.rejectReason} value={reason}
                aria-describedby={`${id}-reject-help`} onChange={(e) => setReason(e.target.value)}
              />
              <small id={`${id}-reject-help`} className="field-hint">{ko.rejectHelp}</small>
            </label>
          )}
          <p className="field-hint">{ko.statusHelp}</p>
          {statusMsg && <p role={statusMsg.ok ? 'status' : 'alert'} className={statusMsg.ok ? 'field-done' : 'field-error'}>{statusMsg.text}</p>}
        </form>

        <section className="fb-detail__git" aria-labelledby={`${id}-git`}>
          <h3 id={`${id}-git`}>{ko.gitTitle}</h3>
          {!pub ? (
            <>
              {/* 보안 — 비공개 취약점 신고(13-129). 주소에 제목 · 본문을 싣지 않는다. 상태는 사람이 바꾼다 */}
              {item.securityReportUrl && guide ? (
                <>
                  <a className="btn btn--primary" href={item.securityReportUrl} target="_blank" rel="noopener noreferrer"
                    aria-describedby={`${id}-sec-gh ${id}-sec-help`}>
                    {ko.securityReport} ↗ <span className="sr-only">{ko.newWindow}</span>
                  </a>
                  <p id={`${id}-sec-gh`} className="field-hint">{ko.githubGuide(guide)}</p>
                </>
              ) : (
                <button type="button" className="btn btn--primary" disabled aria-describedby={`${id}-sec-help`}>{ko.securityReport}</button>
              )}
              <p id={`${id}-sec-help`} className="field-hint">{item.securityReportUrl && guide ? ko.securityHelp : noRepo}</p>
            </>
          ) : (
            <>
              <button type="button" className="btn btn--primary" disabled={!repoReady || busy || preview !== null} onClick={openPreview}>
                {ko.gitRegister}
              </button>
              <p className="field-hint">{repoReady ? ko.gitHelp : noRepo}</p>
            </>
          )}
          {gitErr && !preview && <p role="alert" className="field-error">{gitErr}</p>}
          {opened && (
            <p role="status" className="field-done">
              {ko.popupBlocked}{' '}
              <a href={opened} target="_blank" rel="noopener noreferrer">{ko.openIssue} ↗ <span className="sr-only">{ko.newWindow}</span></a>
            </p>
          )}
        </section>
      </div>

      {pub && preview && (
        <section className="fb-preview" aria-labelledby={`${id}-pv`}>
          <h3 id={`${id}-pv`}>{ko.previewHead}</h3>
          {guide && <p id={`${id}-gh`} className="field-hint fb-preview__guide">{ko.githubGuide(guide)}</p>}
          {isolated && <p id={`${id}-iso`} role="note" className="fb-preview__isolation">{ko.isolationNote}</p>}
          <label className="fb-field">
            <span>{ko.previewTitle}</span>
            <input type="text" value={pTitle} aria-describedby={isolated ? `${id}-iso` : undefined} onChange={(e) => setPTitle(e.target.value)} />
          </label>
          <label className="fb-field">
            <span>{ko.previewBody}</span>
            <textarea rows={9} value={pBody} aria-describedby={isolated ? `${id}-iso` : undefined} onChange={(e) => setPBody(e.target.value)} />
          </label>
          {preview.bundles.length > 0 && (
            <fieldset className="fb-bundles" aria-describedby={`${id}-bundles-help`}>
              <legend>{ko.bundlesTitle}</legend>
              <p id={`${id}-bundles-help`} className="field-hint">{ko.bundlesHelp}</p>
              <div className="fb-bundles__row">
                <input type="radio" id={`${id}-b0`} name={`${id}-bundle`} checked={bundle === null} onChange={() => setBundle(null)} />
                <label htmlFor={`${id}-b0`}>{ko.bundleNone}</label>
              </div>
              {preview.bundles.map((b) => (
                <div key={b.number} className="fb-bundles__row">
                  <input type="radio" id={`${id}-b${b.number}`} name={`${id}-bundle`} checked={bundle === b.number} onChange={() => setBundle(b.number)} />
                  <label htmlFor={`${id}-b${b.number}`}>#{b.number} {b.title}</label>
                  <a href={b.url} target="_blank" rel="noopener noreferrer">
                    {ko.bundleOpen} ↗ <span className="sr-only">#{b.number} {ko.newWindow}</span>
                  </a>
                </div>
              ))}
            </fieldset>
          )}
          <p className="fb-preview__labels">
            {ko.previewLabels}{' '}
            {preview.labels.map((l) => <span key={l} className="tag tag--quiet">{l}</span>)}
          </p>
          <p className="fb-preview__hidden" role="status">{ko.hidden(preview.hidden)}</p>
          <p className="field-hint">{ko.previewHelp}</p>
          {gitErr && <p role="alert" className="field-error">{gitErr}</p>}
          <div className="fb-dialog__actions">
            <button type="button" className="btn" onClick={() => { setPreview(null); setGitErr(null) }}>{ko.cancel}</button>
            <button type="button" className="btn btn--primary" disabled={busy} onClick={confirmOpen} aria-describedby={guide ? `${id}-gh` : undefined}>
              {ko.confirmOpen} ↗ <span className="sr-only">{ko.newWindow}</span>
            </button>
          </div>
        </section>
      )}

      {pub && (
        <form className="fb-detail__issue" onSubmit={saveIssue}>
          <label htmlFor={`${id}-issue`}>{ko.issueLabel}</label>
          <div className="fb-detail__row">
            <input
              id={`${id}-issue`} type="url" inputMode="url" value={issue} placeholder="https://github.com/…/issues/123"
              aria-describedby={`${id}-issue-help`} onChange={(e) => setIssue(e.target.value)}
            />
            <button type="submit" className="btn" disabled={busy || !repoReady}>{ko.issueSave}</button>
          </div>
          <p id={`${id}-issue-help`} className="field-hint">{ko.issueHelp}</p>
          {bundleStatus && (
            <p className="fb-detail__bundle">
              <a href={bundleStatus.url} target="_blank" rel="noopener noreferrer">
                {ko.bundleStatus(bundleStatus)} ↗ <span className="sr-only">{ko.newWindow}</span>
              </a>
            </p>
          )}
          {issueMsg && <p role={issueMsg.ok ? 'status' : 'alert'} className={issueMsg.ok ? 'field-done' : 'field-error'}>{issueMsg.text}</p>}
        </form>
      )}
    </article>
  )
}
