'use client'

import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react'
import { usePathname, useRouter } from 'next/navigation'
import { PI_EXPORT_REASONS, PI_MEMO_MAX, piReasonProblem } from '@/core/domain/pi-access'
import { maskLogin, maskName } from '@/core/domain/mask'
import { countText } from '@/core/domain/money-view'
import { Switch } from '@/core/ui/switch'
import { DateInput } from '@/core/ui/date-input'
import { common } from '@/core/locales/ko'
import { clearExportPick, parseExportPick, readExportPickRaw } from '@/core/ui/export-pick'
import { showDate } from '@/core/ui/date'
import type { AssetsPresetDto, ChangesPresetDto, InstantSummaryDto, InstantTargetDto, InstantTargetKey, LoginsPresetDto } from '../dto'
import { DEFAULT_PICKED, INSTANT_SUMMARY_HEADER, PERIOD_TARGETS, QUICK_PERIODS, periodProblem, quickPeriod } from '../rules'
import { ko } from '../locales/ko'

/** 생성 결과의 "포함 항목" 에 보일 칸 수 — 나머지는 "외 n" */
const COLUMNS_SHOWN = 6

/** 이메일을 `@` 앞에서만 줄을 바꿀 수 있게 한다(R-180 — 좁은 카드에서 주소 중간을 끊지 않는다). */
function atBreak(v: string | null) {
  if (!v) return v
  const at = v.indexOf('@')
  return at <= 0 ? v : <>{v.slice(0, at)}<wbr />{v.slice(at)}</>
}

type Phase = 'compose' | 'busy' | 'made' | 'saved'
type Result = { summary: InstantSummaryDto; url: string }

/** 창의 저장소는 이 화면 밖에서 바뀌지 않는다 — 구독할 것이 없다 */
const noSubscribe = () => () => {}

/** 과정 6단계에서 지금 단계(0부터) — 정본 Ex13 은 결과가 나오면 4 "파일 생성" 을 칠한다 */
const CURRENT: Record<Phase, number> = { compose: 0, busy: 3, made: 3, saved: 5 }

/**
 * 즉시 내보내기(03-flows 15 "즉시 내보내기", 정본 Ex13) — 과정 6단계 · 새 내보내기 · 생성 결과.
 * 서버가 만든 묶음을 **이 창의 메모리에만** 들고 "내려받기" 가 저장한다(03-decisions 11-2 — 서버에 남기지 않는다).
 * 자산 목록의 "선택 항목 내보내기 →" 로 오면(`fromPick`) 그 창에 둔 고른 자산을 읽는다(13-12). 변경 이력 화면에서 오면
 * (`changesPreset`) 변경 이력 줄만 골라 그 거르기를 들고, 기간 칸에 그 화면의 기간을 담는다(13-32). 로그인 이력 화면에서 오면
 * (`loginsPreset`) 로그인 이력 줄만 골라 두고 기간 칸에 그 기간(최근 7일)을 담는다(13-39). 자산 목록 화면의 "이 조건으로 내보내기 →" 로 오면
 * (`assetsPreset`) 자산 목록 줄만 골라 "자산 목록 — 거른 조건(…) n대" 로 두고, 만들 때 그 거르기 값을 보내 서버가 다시 거른다(13-183).
 * 고른 자산(`fromPick`)과 함께 오면 고른 자산이 먼저다.
 */
export function InstantExport({ targets, fromPick, period, changesPreset, loginsPreset = null, assetsPreset = null, usersOnly = false }: {
  targets: InstantTargetDto[]
  fromPick: boolean
  /** 기간 칸의 기본값 — 이번 달 1일 ~ 오늘(서버가 한국 날짜로 정한다 — 그리는 곳마다 날짜가 달라지지 않게) */
  period: { from: string; to: string }
  changesPreset: ChangesPresetDto | null
  loginsPreset?: LoginsPresetDto | null
  assetsPreset?: AssetsPresetDto | null
  /** 권한 검토에서 왔으면 "K-ITAM 사용자 · 권한" 만 골라 둔다(13-390 ③) — 최고 관리자가 아니면 그 줄이 잠겨 아무것도 고르지 않는다 */
  usersOnly?: boolean
}) {
  const router = useRouter()
  const pathname = usePathname()
  const ids = useId()
  const [picked, setPicked] = useState<Set<InstantTargetKey>>(() => {
    const open = (keys: readonly InstantTargetKey[]) => new Set(targets.filter((t) => t.available && keys.includes(t.key)).map((t) => t.key))
    // 변경 이력에서 왔으면 그 줄만 — 다른 대상은 골라 두지 않는다(13-32). 그냥 열면 정본 Ex13 처럼 자산 목록 · 계정 목록
    return changesPreset ? open(['changes']) : loginsPreset ? open(['logins']) : assetsPreset ? open(['assets']) : usersOnly ? open(['users']) : open(DEFAULT_PICKED)
  })
  const [presetDropped, setPresetDropped] = useState(false)
  const preset = presetDropped ? null : changesPreset
  const [assetsDropped, setAssetsDropped] = useState(false)
  const [from, setFrom] = useState(changesPreset?.from ?? loginsPreset?.from ?? period.from)
  const [to, setTo] = useState(changesPreset?.to ?? loginsPreset?.to ?? period.to)
  const [periodError, setPeriodError] = useState('')
  // 빠른 기간 단추를 누른 횟수 — 두 날짜 칸의 `key` 다. 지금 기간과 같은 단추를 눌러도 친 틀린 글자가 그 값으로 되돌아간다(리뷰 R-88)
  const [fills, setFills] = useState(0)
  // "이번 달 · 지난달 · 올해"(03-decisions 13-107) — 오늘은 서버가 정한 기본 기간의 끝일(한국 날짜)에서 잡는다. 그리는 곳마다 날짜가 달라지지 않게
  const today = useMemo(() => new Date(`${period.to}T12:00:00+09:00`), [period.to])
  const quick = useMemo(() => QUICK_PERIODS.map((q) => ({ key: q, ...quickPeriod(q, today) })), [today])
  // 고른 자산은 이 창의 저장소에서 — 자산 목록에서 온 때만(그냥 연 화면에 지난 선택이 끼지 않게). 서버에서는 없다
  const raw = useSyncExternalStore(noSubscribe, () => (fromPick ? readExportPickRaw() : null), () => null)
  const [dropped, setDropped] = useState(false)
  const pick = useMemo(() => (dropped ? null : parseExportPick(raw)), [raw, dropped])
  // 자산 목록의 거르기 — 고른 자산이 있으면 그것이 먼저다(03-flows 15 "대상 선택")
  const assetsFilter = assetsDropped || pick !== null ? null : assetsPreset
  const [mask, setMask] = useState(true)
  // 가림 끈 내보내기의 사유(03-flows 36, 13-289 · 리뷰 R-243) — 끌 때만 칸이 열리고, 고르기 전에는 생성 버튼이 눌리지 않는다
  const [reason, setReason] = useState('')
  const [memo, setMemo] = useState('')
  const reasonBlocked = !mask && piReasonProblem({ reason, memo }) !== null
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

  /** "조건 풀기"(자산 목록) — 자산 목록 전체로. 주소의 거르기도 지운다(새로 고쳐도 되살아나지 않게) */
  function dropAssetsFilter() {
    setAssetsDropped(true)
    router.replace(pathname)
  }

  /** "조건 풀기" — 변경 이력 전부로. 기간은 둔다 */
  function dropPreset() {
    setPresetDropped(true)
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
    // 기간 — 서버와 같은 판정. 끝일이 앞서면 늘 막고, 빈 칸 · 읽지 못한 글자는 기간이 걸리는 대상을 골랐을 때 막는다.
    // 읽지 못한 글자는 빈 칸이 아니다 — 꼴이 틀렸다고 공용 날짜 문장으로 말한다(리뷰 R-88)
    const unreadable = [`${ids}-from`, `${ids}-to`].find((id) => !(document.getElementById(id) as HTMLInputElement | null)?.checkValidity())
    const problem = unreadable ? 'unreadable' : periodProblem({ from, to })
    const needsPeriod = chosen.some((k) => PERIOD_TARGETS.includes(k))
    if (problem === 'reversed' || (problem !== null && needsPeriod)) {
      setPeriodError(problem === 'reversed' ? common.periodReversed : problem === 'unreadable' ? common.dateInvalid : ko.periodMissing)
      document.getElementById(problem === 'reversed' ? `${ids}-to` : unreadable ?? `${ids}-from`)?.focus()
      return
    }
    setPhase('busy'); setError(''); setPeriodError('')
    const res = await fetch('/api/exports/instant', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targets: chosen,
        // 고른 자산 · 조건은 자산 목록과 위험 평가 자료(같은 자산 원장) 둘에 걸린다(13-327 · 리뷰 392)
        assetIds: chosen.includes('assets') || chosen.includes('risk') ? pick : null,
        assetQuery: (chosen.includes('assets') || chosen.includes('risk')) && assetsFilter ? assetsFilter.query : null,
        period: { from, to },
        changes: chosen.includes('changes') && preset?.text ? { entity: preset.entity, entityId: preset.entityId } : null,
        mask,
        ...(mask ? {} : { reason, memo: memo.trim() || null }),
      }),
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
                const isPreset = t.key === 'changes' && Boolean(preset?.text)
                const isFilter = t.key === 'assets' && assetsFilter !== null
                return (
                  <div key={t.key} className={t.available ? 'exports__target' : 'exports__target is-locked'}>
                    <label className="inline-check">
                      <input
                        type="checkbox" name="targets" value={t.key}
                        checked={t.available && picked.has(t.key)} disabled={!t.available || phase === 'busy'}
                        onChange={(e) => toggle(t.key, e.target.checked)}
                      />
                      {isPick ? ko.pickedAssetsLabel(pickCount)
                        : isFilter ? ko.assetsFilteredLabel(assetsFilter!.text, assetsFilter!.count)
                          : isPreset ? ko.changesFilteredLabel(preset!.text!) : t.label}
                    </label>
                    {isPick
                      ? <button type="button" className="btn btn--sm" onClick={dropPick}>{ko.pickedReset}</button>
                      : isFilter
                        ? <button type="button" className="btn btn--sm" onClick={dropAssetsFilter}>{ko.assetsPresetReset}</button>
                        : isPreset
                          ? <button type="button" className="btn btn--sm" onClick={dropPreset}>{ko.changesPresetReset}</button>
                          : (
                            // " · " 로 이은 보조 글은 마디마다 줄을 바꾸지 않는다 — 좁으면 구분자 뒤에서만 줄이 바뀐다(R-71, 디자인 합의)
                            <span className="exports__target-note" title={t.title}>
                              {t.note.split(' · ').map((part, i) => (
                                <span key={i} className="exports__target-part">{i > 0 ? ` · ${part}` : part}</span>
                              ))}
                            </span>
                          )}
                  </div>
                )
              })}
            </fieldset>

            <div className="exports__grid">
              {/* 기간 — 시작일 · 끝일 한 묶음(fieldset · legend). 틀리면 아래 글을 두 칸에 잇는다 */}
              <fieldset className="exports__period" aria-describedby={`${ids}-period-help${periodError ? ` ${ids}-period-err` : ''}`}>
                <legend>{ko.periodLabel}</legend>
                <div className="exports__period-row">
                  <label className="sr-only" htmlFor={`${ids}-from`}>{ko.periodFrom}</label>
                  <DateInput
                    key={`from-${fills}`} id={`${ids}-from`} name="periodFrom" value={from} required disabled={phase === 'busy'}
                    aria-describedby={periodError ? `${ids}-period-err` : undefined}
                    onChange={(v) => { setFrom(v); setPeriodError('') }}
                  />
                  <span aria-hidden="true">~</span>
                  <label className="sr-only" htmlFor={`${ids}-to`}>{ko.periodTo}</label>
                  <DateInput
                    key={`to-${fills}`} id={`${ids}-to`} name="periodTo" value={to} required disabled={phase === 'busy'}
                    aria-describedby={periodError ? `${ids}-period-err` : undefined}
                    onChange={(v) => { setTo(v); setPeriodError('') }}
                  />
                </div>
                {/* 기간이 걸리는 대상(변경 이력 · 로그인 이력 · 비용)을 골랐을 때만 — 누르면 두 날짜 칸을 채운다(13-107, 그림 U7 ②) */}
                {[...picked].some((k) => PERIOD_TARGETS.includes(k)) && (
                  <div className="exports__quick" role="group" aria-label={ko.quickPeriodLabel}>
                    {quick.map((q) => (
                      <button
                        key={q.key} type="button" className="btn btn--sm" disabled={phase === 'busy'}
                        aria-pressed={from === q.from && to === q.to}
                        onClick={() => { setFrom(q.from); setTo(q.to); setFills((n) => n + 1); setPeriodError('') }}
                      >
                        {ko.quickPeriod[q.key]}
                      </button>
                    ))}
                  </div>
                )}
                <p className="form-help" id={`${ids}-period-help`}>{ko.periodHelp}</p>
                {periodError && <p className="field-error" id={`${ids}-period-err`} role="alert">{periodError}</p>}
              </fieldset>

              <div className="exports__field">
                <span className="exports__field-label" id={`${ids}-format`}>{ko.formatLabel}</span>
                <p className="exports__format" aria-labelledby={`${ids}-format`}>{ko.formatValue}</p>
              </div>
            </div>

            <div className="exports__mask">
              <Switch on={mask} label={ko.maskTitle} onChange={setMask} disabled={phase === 'busy'} />
              <div>
                <strong>{ko.maskTitle}</strong>
                <p className="form-help">{ko.maskHelp}</p>
                {(picked.has('changes') || picked.has('logins')) && <p className="form-help">{ko.maskHelpMore}</p>}
                {/* 가림을 끄면 주황 한 줄(13-390 ④) — 확인 창은 두지 않는다. 스위치를 누른 자리에서 읽히게 polite 로 알린다 */}
                <p className="form-help exports__mask-off" role="status">{mask ? '' : ko.maskOffWarn}</p>
              </div>
            </div>

            {/* 내보내기 사유 — 가림을 끌 때만 그 바로 아래(13-289 ②). 기타면 메모 필수. 안내 문장 없음(design-system v3.9) */}
            {!mask && (
              <div className="exports__reason">
                <label className="exports__field" htmlFor={`${ids}-reason`}>
                  <span className="exports__field-label">{common.piAccess.reasonLabel}</span>
                  <select
                    id={`${ids}-reason`} name="reason" required value={reason} disabled={phase === 'busy'}
                    onChange={(e) => setReason(e.target.value)}
                  >
                    <option value="" disabled>{common.piAccess.reasonPick}</option>
                    {PI_EXPORT_REASONS.map((r) => <option key={r} value={r}>{common.piAccess.reason[r]}</option>)}
                  </select>
                </label>
                {reason === 'OTHER' && (
                  <label className="exports__field" htmlFor={`${ids}-memo`}>
                    <span className="exports__field-label">{common.piAccess.memoLabel}</span>
                    <textarea
                      id={`${ids}-memo`} name="memo" rows={2} maxLength={PI_MEMO_MAX} required value={memo} disabled={phase === 'busy'}
                      onChange={(e) => setMemo(e.target.value)}
                    />
                  </label>
                )}
              </div>
            )}

            {error && <p className="field-error" id={`${ids}-err`} role="alert">{error}</p>}
            <button type="submit" className="btn btn--primary exports__go" disabled={phase === 'busy' || reasonBlocked}>
              {phase === 'busy' ? ko.generating : ko.generate}
            </button>
          </form>
        </section>

        {/* 생성 결과는 만든 뒤에만(13-63 원칙 ③, 리뷰 R-47) — 만들기 전에는 카드가 없고 폼이 줄 전체를 쓴다. 만들면 제목으로 초점이 간다 */}
        {result && (
          <section className="card exports__result is-made" aria-labelledby={`${ids}-result`}>
            <div className="exports__result-head">
              <h2 id={`${ids}-result`} ref={resultHead} tabIndex={-1}>{ko.resultTitle}</h2>
              <span className="tag tag--ok">{ko.resultDone}</span>
              <span className="num exports__result-at">{showDate(result.summary.generatedAt)}</span>
            </div>
            <div className="exports__result-body">
              <ResultBody r={result} saved={phase === 'saved'} onSave={() => setPhase('saved')} />
            </div>
          </section>
        )}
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
        {s.period && <><dt>{ko.resultPeriod}</dt><dd>{s.period}</dd></>}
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
                <tr><td>{ko.maskExampleEmail}</td><td className="mono exports__mask-val">{atBreak(ko.maskSampleEmail)}</td><td className="mono exports__mask-val">{atBreak(maskLogin(ko.maskSampleEmail))}</td></tr>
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
