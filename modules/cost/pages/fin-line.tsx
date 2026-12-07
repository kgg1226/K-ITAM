import type { ReactNode } from 'react'
import { showDate } from '@/core/ui/date'

/** 꺾은선의 그림 크기(viewBox) — 재무 개요 추이와 같다. 좁은 폭에서는 칸 안에서 가로로 민다 */
const W = 960
const H = 200
const PAD_TOP = 34
const PAD_BOTTOM = 10
/** 이웃 점에 모두 글이 붙으면 하나 걸러 한 줄 위로 올린다 — 점 사이(약 74)가 10자 이름(약 125)보다 좁아 겹친다(리뷰 R-100, 13-212) */
const TIER_UP = 16

export type FinSeries = {
  key: string
  /** 범례 글 — 둘 이상일 때만 범례를 그린다 */
  label: string
  /** 선 색 차례(1 ~ 6, design-system 범주색) */
  tone: number
  /** 달마다 값 — 없는 달은 null(선을 끊지 않고 점만 뺀다) */
  values: (bigint | null)[]
  /** 점 위 글 — 없으면 그리지 않는다 */
  top?: (i: number) => string | null
}

/**
 * 재무 상세의 꺾은선(screens "재무 상세" — 그래프는 막대 · 꺾은선만, 색만으로 가르지 않는다). 재무 개요 추이와 같은 그림 규칙(`fin__*`)이고,
 * 선이 여럿이면 범례에 이름을 글로 적는다. 달 아래 칸(`below`)은 부르는 쪽이 채운다 — 그달 금액 · 증감률 같은 글.
 */
export function FinLine({ label, periods, series, below, stagger = false }: {
  /** 그림의 설명 — 화면 읽기 프로그램이 읽는다 */
  label: string
  periods: readonly string[]
  series: readonly FinSeries[]
  below?: (i: number) => ReactNode
  /** 점 위 글이 긴 이름이면 켠다 — 이웃 점에 모두 글이 있을 때 하나 걸러 위 줄로(갱신 예정의 소프트웨어 이름, 13-212) */
  stagger?: boolean
}) {
  // 점 위 글의 높이 차례 — 바로 앞 점에 아래 줄 글이 있으면 이 점의 글은 위 줄. 끝 점(누계)은 오른쪽 끝에 맞추므로 늘 아래 줄
  const n = periods.length
  const tiers = series.map((s) => {
    const t: number[] = []
    s.values.forEach((v, i) => {
      const has = stagger && v !== null && !!s.top?.(i) && i !== n - 1
      t.push(has && i > 0 && t[i - 1] === 0 ? 1 : has ? 0 : -1)
    })
    return t
  })
  const padTop = PAD_TOP + (tiers.some((t) => t.includes(1)) ? TIER_UP : 0)
  const all = series.flatMap((s) => s.values.filter((v): v is bigint => v !== null))
  const max = all.reduce((m, v) => (v > m ? v : m), 0n)
  const min = all.reduce((m, v) => (v < m ? v : m), max)
  const span = max - min
  const y = (v: bigint) => {
    if (span === 0n) return (padTop + H - PAD_BOTTOM) / 2
    return padTop + (H - padTop - PAD_BOTTOM) * (1 - Number(((v - min) * 1000n) / span) / 1000)
  }
  const x = (i: number) => ((i + 0.5) / n) * W
  // 위 줄 글은 양옆 점 가운데 가장 높은 점보다 위 — 오르는 선에서 다음 점의 아래 줄 글과 겹치지 않는다
  const upperY = (values: readonly (bigint | null)[], i: number) =>
    Math.min(...[i - 1, i, i + 1].map((k) => values[k]).filter((v): v is bigint => v !== null && v !== undefined).map(y)) - 10 - TIER_UP
  const one = series.length === 1
  return (
    <>
      {!one && (
        <ul className="fin__legend fin-line__legend" aria-label={label}>
          {series.map((s) => (
            <li key={s.key}>
              <span className={`fin__swatch fin-line__tone--${s.tone}`} aria-hidden="true" />
              <span className="fin__legend-name">{s.label}</span>
            </li>
          ))}
        </ul>
      )}
      {/* 좁은 화면에서는 이 칸 안에서만 가로로 민다 — 키보드로도 밀 수 있게 초점을 받는다(Modern Web Guidance responsive-table) */}
      <div className="fin__chart" role="region" aria-label={label} tabIndex={0}>
        <svg viewBox={`0 0 ${W} ${H}`} className="fin__svg" role="img" aria-label={label}>
          {series.map((s, si) => {
            const pts = s.values.map((v, i) => (v === null ? null : `${x(i).toFixed(1)},${y(v).toFixed(1)}`)).filter((p): p is string => p !== null)
            if (pts.length === 0) return null
            const firstI = s.values.findIndex((v) => v !== null)
            const lastI = s.values.length - 1 - [...s.values].reverse().findIndex((v) => v !== null)
            return (
              <g key={s.key} className={`fin-line__tone--${s.tone}`}>
                {one && <polygon points={`${x(firstI).toFixed(1)},${H} ${pts.join(' ')} ${x(lastI).toFixed(1)},${H}`} className="fin__area" />}
                <polyline points={pts.join(' ')} className="fin__line fin-line__line" />
                {s.values.map((v, i) => {
                  if (v === null) return null
                  const now = i === n - 1
                  const text = s.top?.(i)
                  return (
                    <g key={periods[i]}>
                      <circle cx={x(i)} cy={y(v)} r={now ? 5 : 3.5} className={now ? 'fin__dot fin__dot--now fin-line__dot' : 'fin__dot fin-line__dot'} />
                      {/* 끝 점의 글은 오른쪽 끝을 점에 맞춘다 — 가운데 맞춤이면 그림 밖으로 잘린다 */}
                      {text && (
                        <text x={now ? x(i) + 6 : x(i)} y={tiers[si]![i] === 1 ? upperY(s.values, i) : y(v) - 10} textAnchor={now && n > 1 ? 'end' : 'middle'} className={now ? 'fin__val fin__val--now' : 'fin__val'}>{text}</text>
                      )}
                    </g>
                  )
                })}
              </g>
            )
          })}
        </svg>
        <ol className="fin__months" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>
          {periods.map((p, i) => (
            <li key={p}>
              <span className="fin__month">{showDate(p)}</span>
              {below?.(i)}
            </li>
          ))}
        </ol>
      </div>
    </>
  )
}
