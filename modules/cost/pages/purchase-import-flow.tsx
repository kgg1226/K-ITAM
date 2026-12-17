'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { StepList } from '@/core/ui/step-list'
import type { PurchaseImportApplyDto, PurchaseImportPreviewDto } from '../dto'
import { ko } from '../locales/ko'

const API = '/api/cost/purchase-import'
const m = ko.purchaseImport
type Counts = PurchaseImportPreviewDto['counts']

async function message(res: Response) {
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return (j.message as string | undefined) ?? ko.failed
}

/** 건수 줄 · 결과 줄 — 같은 항목 · 순서(변경 · 그대로 · 계약 연동 · 오류, 13-239). 오류만 붉은색, 계약 연동은 무채색 */
function CountLine({ counts }: { counts: Counts }) {
  const values = [counts.updated, counts.unchanged, counts.contract, counts.error]
  return (
    <p className="import__counts num purchase-import__counts">
      {m.labels.map((label, i) => (
        <span key={label} className={i === 3 && values[i]! > 0 ? 'is-error' : undefined}>{label} <b>{values[i]}</b></span>
      ))}
    </p>
  )
}

/**
 * 구매 정보 가져오기의 네 단계(03-flows 14-2). 고른 파일은 이 화면이 들고 있다 — 미리보기와 적용에 같은 파일을 보낸다.
 * 적용 때 서버가 다시 판정해 미리보기와 다르면 적용하지 않고 새 미리보기를 돌려준다(`applied: false`).
 */
export function PurchaseImportFlow({ locale, columns, unread, blank, filename }: {
  locale: string; columns: string[]; unread: string[]; blank: number; filename: string
}) {
  const [file, setFile] = useState<File | null>(null)
  const [preview, setPreview] = useState<PurchaseImportPreviewDto | null>(null)
  const [stale, setStale] = useState(false)
  const [done, setDone] = useState<Counts | null>(null)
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
    if (!(picked instanceof File) || picked.size === 0) { setError(m.noFile); return }
    setDone(null); setStale(false)
    const p = (await send(new FormData(e.currentTarget))) as PurchaseImportPreviewDto | null
    if (!p) return
    setFile(picked); setPreview(p)
  }

  async function apply() {
    if (!file || !preview) return
    const body = new FormData()
    body.set('file', file)
    body.set('fingerprint', preview.fingerprint)
    const r = (await send(body)) as PurchaseImportApplyDto | null
    if (!r) return
    if (!r.applied) { setPreview(r.preview); setStale(true); return }
    setDone(r.counts)
    setPreview(null); setFile(null); setStale(false)
    form.current?.reset()
  }

  function cancel() {
    setPreview(null); setFile(null); setStale(false); setError('')
    form.current?.reset()
  }

  const step = done ? 4 : preview ? 3 : 1
  const ready = preview ? preview.counts.updated : 0

  return (
    <>
      <StepList labels={m.steps} current={step} label={m.stepsLabel} />

      <section className="card purchase-import__card" aria-labelledby="purchase-template-title">
        <h2 id="purchase-template-title">{m.templateTitle}</h2>
        <p className="form-help">{m.templateCols(columns.length)} · {m.templateBlank(blank)}</p>
        <div className="import__colchips">
          {columns.map((c) => (
            <span key={c}>{c}{unread.includes(c) && <small className="purchase-import__opt"> · {m.templateRead}</small>}</span>
          ))}
        </div>
        <div className="import__download">
          <a className="btn" href={`${API}/template`} download>{m.templateDownload}</a>
          <span className="form-help mono">{filename}</span>
        </div>
      </section>

      <section className="card purchase-import__card" aria-labelledby="purchase-upload-title">
        <h2 id="purchase-upload-title">{m.uploadTitle}</h2>
        <form ref={form} className="import__form" onSubmit={runPreview} method="post" encType="multipart/form-data">
          <label className="import__drop" htmlFor="purchase-import-file">
            <span>{m.uploadFile}</span>
            <input id="purchase-import-file" type="file" name="file" accept=".csv,text/csv" required aria-describedby="purchase-import-limit"
              onChange={() => { setPreview(null); setStale(false); setDone(null) }} />
            <span id="purchase-import-limit" className="form-help">{m.uploadLimit}</span>
          </label>
          <button type="submit" className="btn btn--primary" disabled={busy}>{m.uploadRun}</button>
        </form>
      </section>

      {error && <p className="field-error" role="alert">{error}</p>}

      {preview && (
        <section className="card purchase-import__card" aria-labelledby="purchase-preview-title">
          <h2 id="purchase-preview-title" ref={head} tabIndex={-1}>{m.previewTitle}</h2>
          {/* 재판정은 사용자 잘못이 아니므로 주의 안내 띠(주황) — 건수 줄 바로 위(13-246 ③) */}
          {stale && <p className="band band--wait" role="status">{m.previewStale}</p>}
          <CountLine counts={preview.counts} />
          {preview.errors.length === 0 ? <p className="form-help">{m.previewNone}</p> : (
            <ul className="purchase-import__errors">
              {preview.errors.map((e) => (
                <li key={e.rowNo}>
                  <span className="purchase-import__row num">{m.row(e.rowNo)}</span>
                  <span>{e.reasons.map((x) => <span key={x} className="purchase-import__why">{x}</span>)}</span>
                </li>
              ))}
            </ul>
          )}
          <div className="purchase-import__actions">
            {/* 적용할 줄이 없으면 버튼 이름은 그대로 "적용" 이고 꺼진다. 까닭은 보조 글로 잇는다(13-246 ②) */}
            {ready === 0 && <span id="purchase-apply-none" className="purchase-import__none">{m.applyNothing}</span>}
            <button type="button" className="btn" disabled={busy} onClick={cancel}>{m.cancel}</button>
            <button type="button" className="btn btn--primary" disabled={busy || ready === 0} onClick={apply}
              aria-describedby={ready === 0 ? 'purchase-apply-none' : undefined}>
              {ready === 0 ? m.applyOff : m.apply(preview.counts.error, ready)}
            </button>
          </div>
        </section>
      )}

      {done && (
        <section className="card purchase-import__card" aria-labelledby="purchase-done-title">
          <h2 id="purchase-done-title" ref={head} tabIndex={-1}>{m.doneTitle}</h2>
          <div role="status"><CountLine counts={done} /></div>
          <Link className="btn" href={`/${locale}/costs`}>{m.back}</Link>
        </section>
      )}
    </>
  )
}
