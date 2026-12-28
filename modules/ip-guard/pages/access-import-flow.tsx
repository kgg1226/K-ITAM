'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { StepList } from '@/core/ui/step-list'
import { accessLocationHref } from '@/core/ui/links'
import type { AccessImportApplyDto, AccessImportPreviewDto, RemoteAccessSourceDto } from '../dto'
import { REMOTE_ACCESS_SOURCES, isRemoteAccessSource } from '../rules'
import { ko } from '../locales/ko'

const t = ko.access
const API = '/api/ip-guard/access-location/import'

async function message(res: Response) {
  const j = await res.json().catch(() => ({ message: ko.failed }))
  return (j.message as string | undefined) ?? ko.failed
}

/**
 * 접속 위치 가져오기의 네 단계(03-flows 30 · 14). 고른 파일은 이 화면이 들고 있다 — 미리보기와 적용에 같은 파일을 보낸다. 적용 때 서버가 다시
 * 판정해 미리보기와 다르면 적용하지 않고 새 미리보기를 돌려준다. 건수 줄은 해외만 주황, 오류만 붉은색(기준 그림 Q40).
 */
export function AccessImportFlow({ locale, lastSource }: { locale: string; lastSource: RemoteAccessSourceDto | null }) {
  const [file, setFile] = useState<File | null>(null)
  // 출처 — 처음 가져올 때만 비워 두고 고르게 하고, 두 번째부터는 지난번 값을 미리 채운다(리뷰 R-235 디자인 합의)
  const [source, setSource] = useState<RemoteAccessSourceDto | ''>(lastSource ?? '')
  const [preview, setPreview] = useState<AccessImportPreviewDto | null>(null)
  const [stale, setStale] = useState(false)
  const [done, setDone] = useState<{ added: number; unconfirmed: number } | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const head = useRef<HTMLHeadingElement>(null)

  useEffect(() => { if (preview || done) head.current?.focus() }, [preview, done])

  async function send(body: FormData) {
    setBusy(true); setError('')
    const res = await fetch(API, { method: 'POST', body })
    setBusy(false)
    if (!res.ok) { setError(await message(res)); return null }
    return res.json()
  }

  async function runPreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const picked = data.get('file')
    if (!(picked instanceof File) || picked.size === 0) { setError(t.importNoFile); return }
    if (!isRemoteAccessSource(data.get('source'))) { setError(t.sourceRequired); return }
    setDone(null); setStale(false)
    const p = (await send(new FormData(e.currentTarget))) as AccessImportPreviewDto | null
    if (!p) return
    setFile(picked); setPreview(p)
  }

  async function apply() {
    if (!file || !preview) return
    const body = new FormData()
    body.set('file', file)
    body.set('fingerprint', preview.fingerprint)
    body.set('source', source)
    const r = (await send(body)) as AccessImportApplyDto | null
    if (!r) return
    if (!r.applied) { setPreview(r.preview); setStale(true); return }
    setDone({ added: r.added, unconfirmed: r.unconfirmed })
    setPreview(null); setFile(null); setStale(false)
    form.current?.reset()
  }

  function cancel() {
    setPreview(null); setFile(null); setStale(false); setError('')
    form.current?.reset()
  }

  const step = done ? 4 : preview ? 2 : 1
  const c = preview?.counts
  const values = c ? [c.domestic, c.abroad, c.unregistered, c.error] : []
  const ready = c ? c.domestic + c.abroad : 0

  return (
    <>
      <StepList labels={t.importSteps} current={step} label={t.importStepsLabel} />

      <section className="card people-import__card" aria-labelledby="access-upload-title">
        <h2 id="access-upload-title">{t.importFile}</h2>
        <p className="access-import__example"><a className="btn btn--sm" href={`${API}/template`} download>{t.importExample}</a></p>
        <form ref={form} className="import__form" onSubmit={runPreview} method="post" encType="multipart/form-data">
          <label className="access-import__source">
            <span>{t.colSource}</span>
            <select name="source" required value={source} disabled={preview !== null}
              onChange={(e) => setSource(isRemoteAccessSource(e.target.value) ? e.target.value : '')}>
              <option value="" disabled>{t.sourcePick}</option>
              {REMOTE_ACCESS_SOURCES.map((s) => <option key={s} value={s}>{t.source[s]}</option>)}
            </select>
          </label>
          <label className="import__drop" htmlFor="access-import-file">
            <span>{t.importFile}</span>
            <input id="access-import-file" type="file" name="file" accept=".csv,text/csv" required aria-describedby="access-import-limit"
              onChange={() => { setPreview(null); setStale(false); setDone(null) }} />
            <span id="access-import-limit" className="form-help">{t.importLimit}</span>
          </label>
          <button type="submit" className="btn btn--primary" disabled={busy}>{t.importRun}</button>
        </form>
      </section>

      {error && <p className="field-error" role="alert">{error}</p>}

      {preview && (
        <section className="card people-import__card people-import__preview" aria-labelledby="access-preview-title">
          <h2 id="access-preview-title" ref={head} tabIndex={-1}>{t.importSteps[1]}</h2>
          {stale && <p className="band band--wait" role="status">{t.importStale}</p>}
          {!preview.geo && <p className="band band--wait" role="status">{t.importNoGeo}</p>}
          <p className="import__counts num people-import__counts access-import__counts">
            {t.importCounts.map((label, i) => {
              const tone = values[i]! > 0 ? (i === 1 ? 'is-warn' : i === 3 ? 'is-error' : undefined) : undefined
              return <span key={label} className={tone}>{label} <b>{values[i]}</b></span>
            })}
          </p>
          {preview.problems.length > 0 && (
            <ul className="people-import__errors">
              {preview.problems.slice(0, 50).map((p) => (
                <li key={p.rowNo}>
                  <span className="people-import__row num">{t.importRow(p.rowNo)}</span>
                  <span><span className="people-import__why">{p.reason}</span></span>
                </li>
              ))}
            </ul>
          )}
          <div className="people-import__actions">
            {ready === 0 && <span id="access-apply-none" className="people-import__none">{t.importNothing}</span>}
            <button type="button" className="btn" disabled={busy} onClick={cancel}>{t.importCancel}</button>
            <button type="button" className="btn btn--primary" disabled={busy || ready === 0} onClick={apply}
              aria-describedby={ready === 0 ? 'access-apply-none' : undefined}>
              {ready === 0 ? t.importApplyOff : t.importApply(ready)}
            </button>
          </div>
        </section>
      )}

      {done && (
        <section className="card people-import__card" aria-labelledby="access-done-title">
          <h2 id="access-done-title" ref={head} tabIndex={-1}>{t.importSteps[3]}</h2>
          <p role="status">{t.importDone(done.added, done.unconfirmed)}</p>
          <Link className="btn" href={accessLocationHref(locale, done.unconfirmed > 0 ? { filter: 'unconfirmed' } : {})}>{t.importBack}</Link>
        </section>
      )}
    </>
  )
}
