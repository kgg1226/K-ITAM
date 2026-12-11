import type { ReactNode } from 'react'
import { showDate } from '@/core/ui/date'
import { labelTiers, labelWidth, stackLabelYs } from '../rules'

/** 꺾은선의 그림 크기(viewBox) — 재무 개요 추이와 같다. 좁은 폭에서는 칸 안에서 가로로 민다 */
const W = 960
const H = 200
const PAD_TOP = 34
const PAD_BOTTOM = 10
/** 가로로 겹치는 점 위 글을 한 줄 올리는 높이 — 점 사이(약 74)가 10자 이름(약 125)보다 좁아 겹친다(리뷰 R-100 · 149, 13-212) */
const TIER_UP = 16
/** 점 위 글 기준선의 가장 높은 자리 — 12px 글의 윗부분이 그림 안에 든다 */
const LABEL_TOP = 12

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
  const n = periods.length
  const x = (i: number) => ((i + 0.5) / n) * W
  // 점 위 글의 자리 — 끝 점 글은 오른쪽 끝을 점(+6)에, 첫 점 글은 왼쪽 끝을 점(−6)에 맞추고(가운데 맞춤이면 그림 밖으로 잘린다, 리뷰 R-143),
  // 나머지는 가운데 맞춤
  const placeOf = (i: number): { x: number; anchor: 'start' | 'middle' | 'end' } =>
    n > 1 && i === n - 1 ? { x: x(i) + 6, anchor: 'end' } : n > 1 && i === 0 ? { x: x(i) - 6, anchor: 'start' } : { x: x(i), anchor: 'middle' }
  // 점 위 글의 가로 범위 — 자리(placeOf)와 같은 맞춤
  const spanOf = (text: string, i: number) => {
    const w = labelWidth(text)
    const { x: at, anchor } = placeOf(i)
    return anchor === 'end' ? { from: at - w, to: at } : anchor === 'start' ? { from: at, to: at + w } : { from: at - w / 2, to: at + w / 2 }
  }
  const spans = series.map((s) => s.values.map((v, i) => {
    const text = v === null ? null : s.top?.(i)
    return text ? spanOf(text, i) : null
  }))
  // 점 위 글의 높이 차례 — 끝 점(누계)부터 앞으로 오며 가로로 겹치는 글은 한 줄씩 위로(리뷰 149, 13-212). stagger 가 아니면 모두 점 바로 위
  const tiers = spans.map((sp) => (stagger ? labelTiers(sp) : sp.map((s) => (s ? 0 : -1))))
  const all = series.flatMap((s) => s.values.filter((v): v is bigint => v !== null))
  const max = all.reduce((m, v) => (v > m ? v : m), 0n)
  const min = all.reduce((m, v) => (v < m ? v : m), max)
  const span = max - min
  const layout = (padTop: number) => {
    const y = (v: bigint) => {
      if (span === 0n) return (padTop + H - PAD_BOTTOM) / 2
      return padTop + (H - padTop - PAD_BOTTOM) * (1 - Number(((v - min) * 1000n) / span) / 1000)
    }
    // 위 줄 글은 글이 걸친 가로 범위 안(반 칸 여유)의 점 가운데 가장 높은 점보다 위 — 오르는 선에서 이웃 점 · 선과 겹치지 않는다
    const upperY = (values: readonly (bigint | null)[], i: number, span: { from: number; to: number }, tier: number) => {
      const half = W / n / 2
      const ys = values.flatMap((v, k) => (v !== null && x(k) >= span.from - half && x(k) <= span.to + half ? [y(v)] : []))
      return Math.min(y(values[i]!), ...ys) - 10 - TIER_UP * tier
    }
    // 글마다 세로 자리 — 위 줄 글은 가로로 겹치는 아래 줄 글보다 한 줄 위(stackLabelYs, 리뷰 R-143)
    const labelYs = series.map((s, si) => stackLabelYs(
      s.values.map((v, i) => (v === null || !spans[si]![i] ? null : tiers[si]![i]! > 0 ? upperY(s.values, i, spans[si]![i]!, tiers[si]![i]!) : y(v) - 10)),
      spans[si]!, tiers[si]!, TIER_UP,
    ))
    return { y, labelYs }
  }
  // 위 여백 — 줄 차례만큼 올린 글이 그림 위로 나가면(글 윗부분 = 기준선 −10) 그만큼 더 늘려 다시 잡는다(많아야 세 번)
  let padTop = PAD_TOP + TIER_UP * Math.max(0, ...tiers.flat())
  let { y, labelYs } = layout(padTop)
  for (let k = 0; k < 3; k++) {
    const top = Math.min(LABEL_TOP, ...labelYs.flat().filter((v): v is number => v !== null))
    if (top >= LABEL_TOP) break
    padTop += LABEL_TOP - top
    ;({ y, labelYs } = layout(padTop))
  }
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
                      {/* 끝 점 · 첫 점의 글은 그림 안쪽으로 붙인다(placeOf) — 가운데 맞춤이면 그림 밖으로 잘린다 */}
                      {text && (
                        <text x={placeOf(i).x} y={labelYs[si]![i] ?? y(v) - 10} textAnchor={placeOf(i).anchor} className={now ? 'fin__val fin__val--now' : 'fin__val'}>{text}</text>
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
