'use client'

import type { UnknownColumn } from '@/core/domain/csv/header'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import { StepList } from '@/core/ui/step-list'
import { common, importFlowText as t } from '@/core/locales/ko'
import { ImportRules, ImportTags, ImportUnknown, type ImportGuideSpec } from '@/core/ui/import-guide'

/** 건수 줄의 한 칸 — 1 이상일 때만 색을 입힌다. 오류는 붉은색(`error`), 충돌 · 해외처럼 확인할 것은 주황(`warn`) — 13-387 ③ */
export type ImportCount = { label: string; value: number; tone?: 'error' | 'warn' }
export type ImportProblem = { rowNo: number; reasons: readonly string[] }

/** 미리보기 · 적용 api 의 공통 꼴 — 적용 때 판정이 달라졌으면 적용하지 않고 새 미리보기를 돌려준다 */
/** 미리보기 — `unknown` 은 이름이 다른 열(가져오지 않는다, 리뷰 R-415) */
type Preview = { fingerprint: string; unknown?: readonly UnknownColumn[] }
type Applied<P> = { applied: true } | { applied: false; preview: P }

export type ImportFlowProps<P extends Preview, A extends Applied<P>> = {
  /** 요소 id 앞부분(예 `people`) */
  id: string
  /** 건수 줄 · 오류 목록에 이어 붙이는 `<block>-import__…` 이름(테스트가 찾는 이름). 없으면 id */
  block?: string
  /** 미리보기 · 적용을 보내는 주소(POST, 파일 + fingerprint). 바꾸지 않는다 */
  api: string
  /** 예시 파일 칸 — 종류마다 다르다(열 칩 · 분류 선택 등). 없으면 파일 업로드 칸 머리에 예시 파일 버튼만 둔다 */
  template?: ReactNode
  /** 파일 업로드 칸 제목 · 파일 칸 이름 */
  uploadTitle?: string
  uploadFile?: string
  /** 형식 태그 줄(파일 칸 안)과 대조 칸(미리보기 버튼 아래) — 안내 문장 대신 값만(screens/integrity "대조 칸과 형식 태그", 리뷰 R-323) */
  guide: ImportGuideSpec
  /** 파일 칸 위의 추가 입력(원격 접속 기록의 출처). 미리보기 중에는 `locked` — 미리보기 때 보낸 값을 적용에도 그대로 보낸다 */
  fields?: (locked: boolean) => ReactNode
  /** 미리보기 전 확인 — 오류 글을 돌려주면 보내지 않는다 */
  check?: (data: FormData) => string | null
  stale: string
  notice?: (p: P) => ReactNode
  counts: (p: P) => ImportCount[]
  problems: (p: P) => ImportProblem[]
  /** 오류 목록 상한 — 넘는 행은 목록 끝에 "외 n건"(원격 접속 기록 50행) */
  problemLimit?: number
  /** 적용할 행 수 · 빼는 행(오류 등) · 단위(명 · 건 · 대) */
  ready: (p: P) => number
  skip: (p: P) => { label: string; n: number }[]
  unit: string
  /** 적용한 뒤의 결과 칸 내용 */
  done: (r: Extract<A, { applied: true }>) => ReactNode
}

async function message(res: Response) {
  const j = await res.json().catch(() => ({ message: common.failed }))
  return (j.message as string | undefined) ?? common.failed
}

/** 건수 줄 — 미리보기와 결과 줄이 같은 항목 · 순서다(13-239) */
export function ImportCountLine({ block, items }: { block: string; items: ImportCount[] }) {
  return (
    <p className={`import__counts num import-flow__counts ${block}-import__counts`}>
      {items.map((c) => (
        <span key={c.label} className={c.value > 0 && c.tone ? (c.tone === 'error' ? 'is-error' : 'is-warn') : undefined}>
          {c.label} <b>{c.value}</b>
        </span>
      ))}
    </p>
  )
}

/**
 * CSV 가져오기의 네 단계(예시 파일 다운로드 · 파일 업로드 · 미리보기 · 적용) — 임직원 · 교육 이수 · 구매 정보 · 원격 접속 기록이 함께 쓴다
 * (screens/integrity "가져오기 공통", 리뷰 R-321). 선택한 파일은 이 화면이 보관해 미리보기와 적용에 같은 파일을 보낸다. 자산은 묶음(`import_batch`)
 * 구조라 이 틀을 쓰지 않고 건수 줄 · 버튼 글만 맞춘다.
 */
export function ImportFlow<P extends Preview, A extends Applied<P>>(props: ImportFlowProps<P, A>) {
  const { id } = props
  const block = props.block ?? id
  const [file, setFile] = useState<File | null>(null)
  const [extra, setExtra] = useState<[string, string][]>([])
  const [preview, setPreview] = useState<P | null>(null)
  const [stale, setStale] = useState(false)
  const [done, setDone] = useState<Extract<A, { applied: true }> | null>(null)
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const form = useRef<HTMLFormElement>(null)
  const head = useRef<HTMLHeadingElement>(null)

  // 미리보기 · 결과가 나오면 그 머리로 초점을 옮긴다 — 화면 읽기 프로그램이 건수 줄부터 읽는다
  useEffect(() => { if (preview || done) head.current?.focus() }, [preview, done])

  async function send(body: FormData) {
    setBusy(true); setError('')
    const res = await fetch(props.api, { method: 'POST', body })
    setBusy(false)
    if (!res.ok) { setError(await message(res)); return null }
    return res.json()
  }

  async function runPreview(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const picked = data.get('file')
    if (!(picked instanceof File) || picked.size === 0) { setError(t.noFile); return }
    const bad = props.check?.(data)
    if (bad) { setError(bad); return }
    setDone(null); setStale(false)
    const kept = [...data.entries()].flatMap(([k, v]) => (k !== 'file' && typeof v === 'string' ? [[k, v] as [string, string]] : []))
    const p = (await send(data)) as P | null
    if (!p) return
    setFile(picked); setExtra(kept); setPreview(p)
  }

  async function apply() {
    if (!file || !preview) return
    const body = new FormData()
    body.set('file', file)
    body.set('fingerprint', preview.fingerprint)
    for (const [k, v] of extra) body.set(k, v)
    const r = (await send(body)) as A | null
    if (!r) return
    if (!r.applied) { setPreview((r as { preview: P }).preview); setStale(true); return }
    setDone(r as Extract<A, { applied: true }>)
    setPreview(null); setFile(null); setStale(false)
    form.current?.reset()
    router.refresh()
  }

  function cancel() {
    setPreview(null); setFile(null); setStale(false); setError('')
    form.current?.reset()
  }

  const step = done ? 4 : preview ? 3 : 1
  const ready = preview ? props.ready(preview) : 0
  const problems = preview ? props.problems(preview) : []
  const shown = props.problemLimit ? problems.slice(0, props.problemLimit) : problems
  const card = `card import-flow__card ${block}-import__card`

  return (
    <>
      <StepList labels={t.steps} current={step} label={t.stepsLabel} />

      {props.template}

      <section className={card} aria-labelledby={`${id}-upload-title`}>
        <h2 id={`${id}-upload-title`}>{props.uploadTitle ?? t.uploadTitle}</h2>
        {!props.template && (
          <p className="import-flow__example"><a className="btn btn--sm" href={`${props.api}/template`} download>{t.example}</a></p>
        )}
        <form ref={form} className="import__form" onSubmit={runPreview} method="post" encType="multipart/form-data">
          {props.fields?.(preview !== null)}
          {/* 파일 칸 틀은 label 이 아니다 — 숫자 태그(details)를 누를 때 파일 선택 창이 열리지 않게 */}
          <div className="import__drop">
            <label htmlFor={`${id}-import-file`}>{props.uploadFile ?? t.uploadFile}</label>
            <input id={`${id}-import-file`} type="file" name="file" accept=".csv,text/csv" required aria-describedby={`${id}-import-limit`}
              onChange={() => { setPreview(null); setStale(false); setDone(null) }} />
            <ImportTags id={`${id}-import-limit`} tags={props.guide.tags} />
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>{t.run}</button>
        </form>
        <ImportRules rules={props.guide.rules} />
      </section>

      {error && <p className="field-error" role="alert">{error}</p>}

      {preview && (
        <section className={`${card} import-flow__preview`} aria-labelledby={`${id}-preview-title`}>
          <h2 id={`${id}-preview-title`} ref={head} tabIndex={-1}>{t.previewTitle}</h2>
          {/* 재판정은 사용자 잘못이 아니므로 주의 안내 띠(주황) — 건수 줄 바로 위(13-246 ③) */}
          {stale && <p className="band band--wait" role="status">{props.stale}</p>}
          {props.notice?.(preview)}
          <ImportCountLine block={block} items={props.counts(preview)} />
          <ImportUnknown columns={preview.unknown ?? []} />
          {problems.length === 0 ? <p className="form-help">{t.none}</p> : (
            <>
              <ul className={`import-flow__errors ${block}-import__errors`}>
                {shown.map((e) => (
                  <li key={e.rowNo}>
                    <span className="import-flow__row num">{t.row(e.rowNo)}</span>
                    <span>{e.reasons.map((x) => <span key={x} className="import-flow__why">{x}</span>)}</span>
                  </li>
                ))}
              </ul>
              {problems.length > shown.length && <p className="import-flow__more">{t.more(problems.length - shown.length)}</p>}
            </>
          )}
          <div className="import-flow__actions">
            {/* 적용할 행이 없으면 버튼 이름은 그대로 "적용" 이고 꺼진다. 이유는 보조 글로 잇는다(13-246 ②) */}
            {ready === 0 && <span id={`${id}-apply-none`} className="import-flow__none">{t.nothing}</span>}
            <button type="button" className="btn" disabled={busy} onClick={cancel}>{t.cancel}</button>
            <button type="button" className="btn btn--primary" disabled={busy || ready === 0} onClick={apply}
              aria-describedby={ready === 0 ? `${id}-apply-none` : undefined}>
              {ready === 0 ? t.off : t.apply(props.skip(preview), ready, props.unit)}
            </button>
          </div>
        </section>
      )}

      {done && (
        <section className={card} aria-labelledby={`${id}-done-title`}>
          <h2 id={`${id}-done-title`} ref={head} tabIndex={-1}>{t.steps[3]}</h2>
          {props.done(done)}
        </section>
      )}
    </>
  )
}
