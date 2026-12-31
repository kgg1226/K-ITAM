'use client'

import { useId, useMemo, useRef, useState } from 'react'
import { DateInput } from '@/core/ui/date-input'
import { periodProblem } from '@/core/domain/day'
import { rangeFilename, rangeMonths } from '../rules'
import { ko } from '../locales/ko'
import { saveBlob } from './save-blob'

type Unit = 'year' | 'month'

/**
 * 월별 묶음의 기간 다운로드(screens/evidence "기간 다운로드", 03-flows 15 · 13-390 ② · 리뷰 R-331) — 세그먼트 "연 단위 · 월 단위" +
 * 기간 + 보조 버튼 "다운로드". 연 단위는 묶음이 있는 해만(최근 해가 기본), 월 단위는 공용 월 칸 둘(기본은 둘 다 가장 최근 묶음의 달).
 * 묶음이 없는 달은 버튼 title 에 수만 적고, 하나도 없으면 버튼을 비활성화한다. 순서가 반대면 요청하지 않는다.
 *
 * @param periods 이 사람이 받을 수 있는 묶음의 달(서버가 행마다 canReadExport 로 거른 것)
 * @param max 고를 수 있는 마지막 달 — 이번 달(서버의 한국 날짜)
 */
export function MonthlyRange({ periods, years, max }: {
  periods: string[]
  years: { year: number; count: number }[]
  max: string
}) {
  const ids = useId()
  const latest = useMemo(() => [...periods].sort().at(-1) ?? max, [periods, max])
  const have = useMemo(() => new Set(periods), [periods])
  const [unit, setUnit] = useState<Unit>('year')
  const [year, setYear] = useState(years[0]?.year ?? Number(max.slice(0, 4)))
  const [from, setFrom] = useState(latest)
  const [to, setTo] = useState(latest)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  // 받는 중 두 번째 클릭이 요청을 하나 더 보내지 않게(즉시 내보내기와 같은 꼴)
  const sending = useRef(false)

  const range = unit === 'year'
    ? { from: `${year}-01`, to: `${year}-12` > max ? max : `${year}-12` }
    : { from, to }
  // 순서 판정 · 문구는 다른 기간 칸과 같다(13-425 ② · 리뷰 R-382) — 월 칸이라 "종료 월이 시작 월보다 앞섭니다."
  const reversed = unit === 'month' && periodProblem({ from, to }) === 'reversed'
  const months = !reversed && range.from && range.to ? rangeMonths(range.from, range.to) : []
  const inRange = months.filter((m) => have.has(m))
  const skipped = months.length - inRange.length

  async function download() {
    if (sending.current) return
    if (reversed) { setError(ko.periodProblemText('reversed', true)); return }
    if (inRange.length === 0) return
    sending.current = true; setBusy(true); setError('')
    const q = new URLSearchParams(range)
    const res = await fetch(`/api/exports/range?${q}`).catch(() => null)
    if (!res || !res.ok) {
      const j = res ? await res.json().catch(() => null) : null
      setError(j?.message ?? ko.exportFailed)
    } else {
      saveBlob(await res.blob(), rangeFilename(inRange[0]!, inRange.at(-1)!))
    }
    sending.current = false; setBusy(false)
  }

  return (
    <div className="exports__range">
      <div className="seg" role="group" aria-label={ko.rangeGroup}>
        {(['year', 'month'] as const).map((u) => (
          <button
            key={u} type="button" className={unit === u ? 'on' : undefined} aria-pressed={unit === u}
            onClick={() => { setUnit(u); setError('') }}
          >
            {ko.rangeUnit[u]}
          </button>
        ))}
      </div>
      {unit === 'year' ? (
        <label className="exports__range-year">
          <span className="sr-only">{ko.rangeYearLabel}</span>
          <select className="input" value={year} onChange={(e) => setYear(Number(e.target.value))}>
            {years.map((y) => <option key={y.year} value={y.year}>{ko.rangeYearOption(y.year, y.count)}</option>)}
          </select>
        </label>
      ) : (
        // 두 칸과 "~" 는 한 줄에 둔다(디자인 합의 — 390px 에서도)
        <div className="exports__range-months">
          <label className="sr-only" htmlFor={`${ids}-from`}>{ko.rangeFrom}</label>
          <DateInput
            id={`${ids}-from`} month value={from} placeholder="" aria-describedby={error ? `${ids}-err` : undefined}
            onChange={(v) => { setFrom(v); setError('') }}
          />
          <span aria-hidden="true">~</span>
          <label className="sr-only" htmlFor={`${ids}-to`}>{ko.rangeTo}</label>
          <DateInput
            id={`${ids}-to`} month value={to} placeholder="" invalid={reversed && Boolean(error)} aria-describedby={error ? `${ids}-err` : undefined}
            onChange={(v) => { setTo(v); setError('') }}
          />
        </div>
      )}
      <button
        type="button" className="btn" onClick={download}
        disabled={!reversed && inRange.length === 0} aria-disabled={busy || undefined}
        title={!reversed && skipped > 0 ? ko.rangeSkipped(skipped) : undefined}
      >
        {ko.rangeDownload}
      </button>
      {error && <p className="field-error exports__range-error" id={`${ids}-err`} role="alert">{error}</p>}
    </div>
  )
}
