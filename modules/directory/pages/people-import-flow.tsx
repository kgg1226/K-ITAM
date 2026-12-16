'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { StepList } from '@/core/ui/step-list'
import type { PeopleImportApplyDto, PeopleImportPreviewDto } from '../dto'
import { ko } from '../locales/ko'

const API = '/api/directory/people/import'

async function message(res: Response) {
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return (j.message as string | undefined) ?? ko.failed
}

/**
 * 임직원 가져오기의 네 단계(03-flows 14-1). 고른 파일은 이 화면이 들고 있다 — 미리보기와 적용에 같은 파일을 보낸다.
 * 적용 때 서버가 다시 판정해 미리보기와 다르면 적용하지 않고 새 미리보기를 돌려준다(`applied: false`).
 */
export function PeopleImportFlow({ locale, columns, optional, filename }: {
  locale: string; columns: string[]; optional: string[]; filename: string
}) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<PeopleImportPreviewDto | null>(null)
  const [stale, setStale] = useState(false)
  const [done, setDone] = useState<{ created: number; updated: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const head = useRef<HTMLHeadingElement>(null)

  // 미리보기 · 결과가 나오면 그 머리로 초점을 옮긴다 — 화면 읽기 프로그램이 건수 줄부터 읽는다
  useEffect(() => { if (preview || done) head.current?.focus() }, [preview, done])

  async function send(body: FormData) {
    setBusy(true); setError('')
    const res = await fetch(API, { method: 'POST', body })
    if (!res.ok) { setError(await message(res)); setBusy(false); return null }
    setBusy(false)
    return res.json()
  }

  async function runPreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const picked = new FormData(e.currentTarget).get('file')
    if (!(picked instanceof File) || picked.size === 0) { setError(ko.importNoFile); return }
    setDone(null); setStale(false)
    const p = (await send(new FormData(e.currentTarget))) as PeopleImportPreviewDto | null
    if (!p) return
    setFile(picked); setPreview(p)
  }

  async function apply() {
    if (!file || !preview) return
    const body = new FormData()
    body.set('file', file)
    body.set('fingerprint', preview.fingerprint)
    const r = (await send(body)) as PeopleImportApplyDto | null
    if (!r) return
    if (!r.applied) { setPreview(r.preview); setStale(true); return }
    setDone({ created: r.counts.created, updated: r.counts.updated })
    setPreview(null); setFile(null); setStale(false)
    form.current?.reset()
  }

  function cancel() {
    setPreview(null); setFile(null); setStale(false); setError('')
    form.current?.reset()
  }

  const step = done ? 4 : preview ? 3 : 1
  const values = preview ? [preview.counts.created, preview.counts.updated, preview.counts.unchanged, preview.counts.error] : []
  const ready = preview ? preview.counts.created + preview.counts.updated : 0

  return (
    <>
      <StepList labels={ko.peopleImportSteps} current={step} label={ko.peopleImportStepsLabel} />

      <section className="card people-import__card" aria-labelledby="people-template-title">
        <h2 id="people-template-title">{ko.peopleTemplateTitle}</h2>
        <p className="form-help">{ko.peopleTemplateCols(columns.length)}</p>
        <div className="import__colchips">
          {columns.map((c) => (
            <span key={c}>{c}{optional.includes(c) && <small className="people-import__opt"> · {ko.peopleTemplateOptional}</small>}</span>
          ))}
        </div>
        <ul className="import__notes">{ko.peopleTemplateNotes.map((n) => <li key={n}>{n}</li>)}</ul>
        <div className="import__download">
          <a className="btn" href={`${API}/template`} download>{ko.peopleTemplateDownload}</a>
          <span className="form-help mono">{filename}</span>
        </div>
      </section>

      <section className="card people-import__card" aria-labelledby="people-upload-title">
        <h2 id="people-upload-title">{ko.peopleUploadTitle}</h2>
        <form ref={form} className="import__form" onSubmit={runPreview} method="post" encType="multipart/form-data">
          <label className="import__drop" htmlFor="people-import-file">
            <span>{ko.peopleUploadFile}</span>
            <input id="people-import-file" type="file" name="file" accept=".csv,text/csv" required aria-describedby="people-import-limit"
              onChange={() => { setPreview(null); setStale(false); setDone(null) }} />
            <span id="people-import-limit" className="form-help">{ko.peopleUploadLimit}</span>
          </label>
          <button type="submit" className="btn btn--primary" disabled={busy}>{ko.peopleUploadRun}</button>
        </form>
      </section>

      {error && <p className="field-error" role="alert">{error}</p>}

      {preview && (
        <section className="card people-import__card people-import__preview" aria-labelledby="people-preview-title">
          <h2 id="people-preview-title" ref={head} tabIndex={-1}>{ko.peoplePreviewTitle}</h2>
          {/* 재판정은 사용자 잘못이 아니므로 주의 안내 띠(주황) — 건수 줄 바로 위(13-246 ③) */}
          {stale && <p className="band band--wait" role="status">{ko.peoplePreviewStale}</p>}
          <p className="import__counts num people-import__counts">
            {ko.peoplePreviewLabels.map((label, i) => {
              const warn = i === 3 && values[i]! > 0
              return (
                <span key={label} className={warn ? 'is-warn' : undefined}>{label} <b>{values[i]}</b></span>
              )
            })}
          </p>
          {preview.errors.length === 0 ? <p className="form-help">{ko.peoplePreviewNone}</p> : (
            <ul className="people-import__errors">
              {preview.errors.map((e) => (
                <li key={e.rowNo}>
                  <span className="people-import__row num">{ko.peopleRow(e.rowNo)}</span>
                  <span>{e.reasons.map((x) => <span key={x} className="people-import__why">{x}</span>)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="people-import__actions">
            {/* 적용할 줄이 없으면 버튼 이름은 그대로 "적용" 이고 꺼진다. 까닭은 보조 글로 잇는다(13-246 ②) */}
            {ready === 0 && <span id="people-apply-none" className="people-import__none">{ko.peopleApplyNothing}</span>}
            <button type="button" className="btn" disabled={busy} onClick={cancel}>{ko.peopleApplyCancel}</button>
            <button type="button" className="btn btn--primary" disabled={busy || ready === 0} onClick={apply}
              aria-describedby={ready === 0 ? 'people-apply-none' : undefined}>
              {ready === 0 ? ko.peopleApplyOff : ko.peopleApply(preview.counts.error, ready)}
            </button>
          </div>
        </section>
      )}

      {done && (
        <section className="card people-import__card" aria-labelledby="people-done-title">
          <h2 id="people-done-title" ref={head} tabIndex={-1}>{ko.peopleImportSteps[3]}</h2>
          <p role="status">{ko.peopleApplied(done.created, done.updated)}</p>
          <Link className="btn" href={`/${locale}/people`}>{ko.peopleImportBack}</Link>
        </section>
      )}
    </>
  )
}
