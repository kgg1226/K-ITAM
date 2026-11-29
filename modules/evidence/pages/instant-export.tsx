'use client'

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { maskLogin, maskName } from '@/core/domain/mask'
import { countText } from '@/core/domain/money-view'
import { Switch } from '@/core/ui/switch'
import { clearExportPick, parseExportPick, readExportPickRaw } from '@/core/ui/export-pick'
import { showDate } from '@/core/ui/date'
import type { InstantSummaryDto, InstantTargetDto, InstantTargetKey } from '../dto'
import { INSTANT_SUMMARY_HEADER } from '../rules'
import { ko } from '../locales/ko'

/** 생성 결과의 "포함 항목" 에 보일 칸 수 — 나머지는 "외 n" */
const COLUMNS_SHOWN = 6

type Phase = 'compose' | 'busy' | 'made' | 'saved'
type Result = { summary: InstantSummaryDto; url: string }

/** 창의 저장소는 이 화면 밖에서 바뀌지 않는다 — 구독할 것이 없다 */
const noSubscribe = () => () => {}

/** 과정 6단계에서 지금 단계(0부터) — 정본 Ex13 은 결과가 나오면 4 "파일 생성" 을 칠한다 */
const CURRENT: Record<Phase, number> = { compose: 0, busy: 3, made: 3, saved: 5 }

/**
 * 즉시 내보내기(03-flows 15 "즉시 내보내기", 정본 Ex13) — 과정 6단계 · 새 내보내기 · 생성 결과.
 * 서버가 만든 묶음을 **이 창의 메모리에만** 들고 "내려받기" 가 저장한다(03-decisions 11-2 — 서버에 남기지 않는다).
 * 자산 목록의 "선택 항목 내보내기 →" 로 오면(`fromPick`) 그 창에 둔 고른 자산을 읽는다(13-12).
 */
export function InstantExport({ targets, fromPick }: { targets: InstantTargetDto[]; fromPick: boolean }) {
  const router = useRouter()
  const pathname = usePathname()
  const ids = useId()
  const [picked, setPicked] = useState<Set<InstantTargetKey>>(
    () => new Set(targets.filter((t) => t.available && t.key !== 'audit').map((t) => t.key)),
  )
  // 고른 자산은 이 창의 저장소에서 — 자산 목록에서 온 때만(그냥 연 화면에 지난 선택이 끼지 않게). 서버에서는 없다
  const raw = useSyncExternalStore(noSubscribe, () => (fromPick ? readExportPickRaw() : null), () => null)
  const [dropped, setDropped] = useState(false)
  const pick = useMemo(() => (dropped ? null : parseExportPick(raw)), [raw, dropped])
  const [mask, setMask] = useState(true)
  const [phase, setPhase] = useState<Phase>('compose')
  const [error, setError] = useState('')
  const [result, setResult] = useState<Result | null>(null)
  const resultHead = useRef<HTMLHeadingElement>(null)
  const targetsBox = useRef<HTMLFieldSetElement>(null)

  // 메모리에 든 파일은 화면을 떠나거나 새로 만들 때 놓는다
  useEffect(() => () => { if (result) URL.revokeObjectURL(result.url) }, [result])

  // 결과가 나오면 결과 제목으로 초점을 옮긴다(키보드 · 화면 읽기 프로그램이 결과를 바로 만난다)
  useEffect(() => { if (phase === 'made') resultHead.current?.focus() }, [phase])

  function toggle(key: InstantTargetKey, on: boolean) {
    setPicked((s) => {
      const next = new Set(s)
      if (on) next.add(key)
      else next.delete(key)
      return next
    })
    setError('')
  }

  function dropPick() {
    clearExportPick()
    setDropped(true)
    router.replace(pathname)
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const chosen = targets.filter((t) => picked.has(t.key) && t.available).map((t) => t.key)
    if (chosen.length === 0) {
      setError(ko.pickOne)
      targetsBox.current?.focus()
      return
    }
    setPhase('busy'); setError('')
    const res = await fetch('/api/exports/instant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targets: chosen, assetIds: chosen.includes('assets') ? pick : null, mask }),
    }).catch(() => null)
    if (!res || !res.ok) {
      const j = res ? await res.json().catch(() => null) : null
      setError(j?.message ?? ko.exportFailed); setPhase('compose'); return
    }
    const summary = JSON.parse(decodeURIComponent(res.headers.get(INSTANT_SUMMARY_HEADER) ?? '')) as InstantSummaryDto
    const url = URL.createObjectURL(await res.blob())
    setResult({ summary, url })
    setPhase('made')
    // 최근 내보낸 기록에 방금 줄이 들어간다
    router.refresh()
  }

  const current = CURRENT[phase]
  const pickCount = pick?.length ?? 0

  return (
    <>
      <section className="card exports__process" aria-labelledby={`${ids}-process`}>
        <h2 id={`${ids}-process`}>{ko.processTitle}</h2>
        <ol className="exports__steps">
          {ko.processSteps.map((s, i) => (
            <li
              key={s}
              className={i === current ? 'is-current' : i < current ? 'is-done' : undefined}
              aria-current={i === current ? 'step' : undefined}
            >
              <span className="exports__step-no" aria-hidden="true">{i + 1}</span>
              {s}
            </li>
          ))}
        </ol>
      </section>

      <div className="exports__instant">
        <section className="card exports__new" aria-labelledby={`${ids}-new`}>
          <h2 id={`${ids}-new`}>{ko.newTitle}</h2>
          <form onSubmit={submit} aria-labelledby={`${ids}-new`} noValidate>
            <fieldset className="exports__targets" ref={targetsBox} tabIndex={-1} aria-describedby={error ? `${ids}-err` : undefined}>
              <legend>{ko.whatLabel}</legend>
              {targets.map((t) => {
                const isPick = t.key === 'assets' && pick !== null
                return (
                  <div key={t.key} className={t.available ? 'exports__target' : 'exports__target is-locked'}>
                    <label className="inline-check">
                      <input
                        type="checkbox" name="targets" value={t.key}
                        checked={t.available && picked.has(t.key)} disabled={!t.available || phase === 'busy'}
                        onChange={(e) => toggle(t.key, e.target.checked)}
                      />
                      {isPick ? ko.pickedAssetsLabel(pickCount) : t.label}
                    </label>
                    {isPick
                      ? <button type="button" className="btn btn--sm" onClick={dropPick}>{ko.pickedReset}</button>
                      : <span className="exports__target-note">{t.note}</span>}
                  </div>
                )
              })}
            </fieldset>

            <div className="exports__field">
              <span className="exports__field-label" id={`${ids}-format`}>{ko.formatLabel}</span>
              <p className="exports__format" aria-labelledby={`${ids}-format`}>{ko.formatValue}</p>
            </div>

            <div className="exports__mask">
              <Switch on={mask} label={ko.maskTitle} onChange={setMask} disabled={phase === 'busy'} />
              <div>
                <strong>{ko.maskTitle}</strong>
                <p className="form-help">{ko.maskHelp}</p>
              </div>
            </div>

            {error && <p className="field-error" id={`${ids}-err`} role="alert">{error}</p>}
            <button type="submit" className="btn btn--primary exports__go" disabled={phase === 'busy'}>
              {phase === 'busy' ? ko.generating : ko.generate}
            </button>
          </form>
        </section>

        <section className={result ? 'card exports__result is-made' : 'card exports__result'} aria-labelledby={`${ids}-result`}>
          <div className="exports__result-head">
            <h2 id={`${ids}-result`} ref={resultHead} tabIndex={-1}>{ko.resultTitle}</h2>
            {result && <span className="tag tag--ok">{ko.resultDone}</span>}
            {result && <span className="num exports__result-at">{showDate(result.summary.generatedAt)}</span>}
          </div>
          <div role="status">
            {!result ? <p className="empty">{ko.resultEmpty}</p> : <ResultBody r={result} saved={phase === 'saved'} onSave={() => setPhase('saved')} />}
          </div>
        </section>
      </div>
    </>
  )
}

function ResultBody({ r, saved, onSave }: { r: Result; saved: boolean; onSave: () => void }) {
  const s = r.summary
  return (
    <>
      <dl>
        <dt>{ko.resultFilename}</dt><dd className="mono">{s.filename}</dd>
        <dt>{ko.resultActor}</dt><dd>{s.actor}</dd>
        <dt>{ko.resultChecksum}</dt><dd className="mono">{s.sha256Short}</dd>
      </dl>
      <div className="table-scroll">
        <table className="exports__table exports__table--files">
          <thead>
            <tr><th>{ko.resultFile}</th><th>{ko.resultRows}</th><th>{ko.resultColumns}</th></tr>
          </thead>
          <tbody>
            {s.files.map((f) => (
              <tr key={f.name}>
                <td>{f.name}</td>
                <td className="num">{countText(f.rows)}</td>
                <td className="exports__columns">
                  {f.columns.slice(0, COLUMNS_SHOWN).join(' · ')}
                  {f.columns.length > COLUMNS_SHOWN && ` ${ko.columnsMore(f.columns.length - COLUMNS_SHOWN)}`}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {s.masked && (
        <>
          <h3 className="exports__sub">{ko.maskExampleTitle}</h3>
          <div className="table-scroll">
            <table className="exports__table">
              <thead>
                <tr><th>{ko.maskExampleItem}</th><th>{ko.maskExampleBefore}</th><th>{ko.maskExampleAfter}</th></tr>
              </thead>
              <tbody>
                <tr><td>{ko.maskExampleName}</td><td>{ko.maskSampleName}</td><td>{maskName(ko.maskSampleName)}</td></tr>
                <tr><td>{ko.maskExampleEmail}</td><td className="mono">{ko.maskSampleEmail}</td><td className="mono">{maskLogin(ko.maskSampleEmail)}</td></tr>
              </tbody>
            </table>
          </div>
        </>
      )}
      {/* 메모리에 든 파일을 저장한다 — 서버에 다시 묻지 않는다 */}
      <a className="btn btn--primary exports__go" href={r.url} download={s.filename} onClick={onSave}>
        {saved ? ko.downloaded : ko.download}
      </a>
      <p className="form-help">{ko.resultHelp}</p>
    </>
  )
}
