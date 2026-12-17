import Link from 'next/link'
import { showDate } from '@/core/ui/date'
import type { OpStatus } from '../dto'
import { dayClass, daysLeftText, labeledPoints, WARRANTY_SPAN_DAYS, type LabelSpan, type WarrantyPoint } from '../rules'
import type { AssetButton, AssetListFigures, AssetStatusCounts } from '../service'
import { ko } from '../locales/ko'

/** 도넛에 그리는 보유 상태 — 가운데 숫자(보유 대수, 폐기 제외)와 합이 같다. 대시보드 "하드웨어 자산" 과 같은 색 · 같은 기준 */
const HELD: OpStatus[] = ['IN_USE', 'IN_STOCK', 'REPAIR', 'WIPE_REQUIRED']
const TONE: Record<OpStatus, string> = {
  IN_USE: 'var(--c1)', IN_STOCK: 'var(--cg)', WIPE_REQUIRED: 'var(--c3)', REPAIR: 'var(--c2)', DISPOSED: 'var(--bd2)',
}
/** 분류 막대의 범주색 — 대수 순 앞 여섯(design-system "차트"), 나머지는 회색 한 줄 */
const CLASS_TONE = ['var(--c1)', 'var(--c2)', 'var(--c3)', 'var(--c4)', 'var(--c5)', 'var(--c6)']

/**
 * 자산 목록 위 세 카드 — 인포그래픽형(03-decisions 13-234 · 리뷰 R-152, 기준 그림 `mockup/pages-info-1212/AssetsInfo.png`).
 * 운영 상태 도넛 · 분류 막대 · 무상 수리 만료 타임라인. 값은 필터 버튼 건수와 같은 조건(필터 버튼 줄은 빼고)으로 센다.
 * 항목을 누르면 그 값으로 목록을 거른다 — 지금 거르기는 들고 간다(`hrefOf`). 그림마다 같은 값을 `aria-label` 로 준다.
 * 값이 없으면 빈 그림 대신 "아직 기록이 없습니다" 한 줄(시안 README 공통 2).
 */
export function AssetInfoCards({ counts, figures, statusHref, classHref, warrantyHref }: {
  counts: AssetStatusCounts
  figures: AssetListFigures
  /** 운영 상태 · 분실 항목을 누르면 가는 곳 */
  statusHref: (b: AssetButton) => string
  /** 분류를 누르면 가는 곳 — 분류가 없는 묶음(null)은 링크 없음 */
  classHref: (classId: string) => string
  /** 타임라인 점(자산 하나)을 누르면 가는 곳 */
  warrantyHref: (assetId: string) => string
}) {
  return (
    <div className="assets__figures">
      <StatusCard counts={counts} statusHref={statusHref} />
      <ClassCard figures={figures} classHref={classHref} />
      <WarrantyCard figures={figures} warrantyHref={warrantyHref} />
    </div>
  )
}

function StatusCard({ counts, statusHref }: { counts: AssetStatusCounts; statusHref: (b: AssetButton) => string }) {
  const held = HELD.reduce((sum, s) => sum + counts[s], 0)
  // conic-gradient 의 조각 — 0 인 상태는 조각 없이 범례에만 0(시안 README 자산 목록). 조각이 둘 이상이면 조각 끝마다 바탕색 틈(dataviz 2px)
  const shown = HELD.filter((s) => counts[s] > 0)
  const gap = shown.length > 1 ? 0.5 : 0
  let at = 0
  const stops = shown.map((s) => {
    const from = at
    at += (counts[s] / held) * 100
    return gap > 0 ? `${TONE[s]} ${from}% ${at - gap}%, var(--bg) ${at - gap}% ${at}%` : `${TONE[s]} ${from}% ${at}%`
  })
  return (
    <section className="info-card assets__card assets__card--status" aria-labelledby="assets-info-status">
      <header className="info-card__head">
        <h2 id="assets-info-status" className="info-card__title">{ko.infoStatus}</h2>
        {(held > 0 || counts.LOST > 0) && <p className="info-card__note">{ko.infoStatusNote(held)}</p>}
      </header>
      {held === 0 && counts.LOST === 0 ? (
        <p className="info-card__empty info-card__empty--chart">{ko.infoEmpty}</p>
      ) : (
        <div className="hw-donut assets__donut">
          {held > 0 && (
            <div
              className="hw-donut__ring"
              role="img"
              style={{ background: `conic-gradient(${stops.join(', ')})` }}
              aria-label={`${ko.infoStatus} ${ko.cardHardwareValue(held)} — ${HELD.map((s) => `${ko.opStatus[s]} ${counts[s]}`).join(', ')}`}
            >
              <span className="hw-donut__hole" aria-hidden>
                <b className="hw-donut__num">{held}</b>
                <small className="hw-donut__unit">{ko.cardHardwareUnit}</small>
              </span>
            </div>
          )}
          <ul className="hw-donut__legend">
            {HELD.map((s) => (
              <li key={s}>
                <i className="hw-donut__dot" style={{ background: TONE[s] }} aria-hidden />
                {/* 초기화 필요는 주의(주황 글자) — 상태 의미색은 분실 · 초기화 필요에만(시안 README 공통 6) */}
                <Link href={statusHref(s)} className={s === 'WIPE_REQUIRED' && counts[s] > 0 ? 'is-warn' : undefined}>{ko.opStatus[s]}</Link>
                <b className={`tnum${s === 'WIPE_REQUIRED' && counts[s] > 0 ? ' is-warn' : ''}`}>{counts[s]}</b>
              </li>
            ))}
            {/* 분실은 사고 상태라 운영 상태와 겹친다 — 조각 없이 범례 줄만(붉은 글자는 있을 때만) */}
            <li>
              <i className="hw-donut__dot assets__dot--lost" aria-hidden />
              <Link href={statusHref('LOST')} className={counts.LOST > 0 ? 'is-bad' : undefined}>{ko.incidentStatus.LOST}</Link>
              <b className={`tnum${counts.LOST > 0 ? ' is-bad' : ''}`}>{counts.LOST}</b>
            </li>
          </ul>
        </div>
      )}
    </section>
  )
}

function ClassCard({ figures, classHref }: { figures: AssetListFigures; classHref: (classId: string) => string }) {
  const { top, rest } = figures.classes
  const kinds = top.length + rest.kinds
  const max = Math.max(1, ...top.map((r) => r.count), rest.count)
  const width = (n: number) => `${Math.max(2, (n / max) * 100)}%`
  return (
    <section className="info-card assets__card assets__card--class" aria-labelledby="assets-info-class">
      <header className="info-card__head">
        <h2 id="assets-info-class" className="info-card__title">{ko.infoClass}</h2>
        {kinds > 0 && <p className="info-card__note">{ko.infoClassNote(kinds)}</p>}
      </header>
      {kinds === 0 ? (
        <p className="info-card__empty info-card__empty--chart">{ko.infoEmpty}</p>
      ) : (
        <ul className="assets__bars">
          {top.map((r, i) => (
            <li key={r.classId ?? ''}>
              <span className="assets__bars-name" title={r.name}>
                {r.classId ? <Link href={classHref(r.classId)}>{r.name}</Link> : r.name}
              </span>
              <span className="assets__bars-track" aria-hidden>
                <span style={{ width: width(r.count), background: CLASS_TONE[i] }} />
              </span>
              <b className="tnum" aria-label={`${r.name} ${ko.cardHardwareValue(r.count)}`}>{r.count}</b>
            </li>
          ))}
          {rest.kinds > 0 && (
            <li>
              <span className="assets__bars-name">{ko.infoClassRest(rest.kinds)}</span>
              <span className="assets__bars-track" aria-hidden><span style={{ width: width(rest.count), background: 'var(--cg)' }} /></span>
              <b className="tnum">{rest.count}</b>
            </li>
          )}
        </ul>
      )}
    </section>
  )
}

/**
 * 타임라인 글자를 고를 때 가정하는 그림 폭(px) — 좁은 칸(1280px 의 세 카드 줄 · 390px 한 줄, 실제 324 ~ 410px)과
 * 넓은 칸(1080px 이하 두 카드 줄에서 카드가 한 줄을 다 쓸 때, 600px 이상). 넓은 쪽 글자는 컨테이너 질의로 바꿔 보인다(globals.css).
 */
const TL_NARROW_PX = 320
const TL_WIDE_PX = 600
/** 글자 폭 어림(12px) — 자산번호는 고정폭 글꼴, 한글은 한 자 12px. 실제보다 조금 넉넉하게 잡는다 */
const textPx = (s: string, mono: boolean) => [...s].reduce((w, c) => w + (c.charCodeAt(0) > 0x7f ? 12 : c === ' ' ? 4 : mono ? 7.3 : 7.5), 0)
/** 글자와 글자 사이에 둘 틈(px) */
const TL_GAP_PX = 8

function WarrantyCard({ figures, warrantyHref }: { figures: AssetListFigures; warrantyHref: (assetId: string) => string }) {
  const { points, beforeSpan, afterSpan } = figures.warranty
  // 보이는 범위 — 점과 오늘을 모두 담는 가장 좁은 구간, 1년 밖에 모은 자산이 있으면 그쪽 끝을 1년으로 편다. 양 끝에 4% 여백
  const lo = Math.min(0, ...points.map((p) => p.days), beforeSpan > 0 ? -WARRANTY_SPAN_DAYS : 0)
  const hi = Math.max(0, ...points.map((p) => p.days), afterSpan > 0 ? WARRANTY_SPAN_DAYS : 0)
  const span = Math.max(1, hi - lo)
  const pos = (days: number) => 4 + ((days - lo) / span) * 92
  const x = (days: number) => `${pos(days)}%`
  const end = (days: number) => pos(days) > 72
  const text = (p: WarrantyPoint) => {
    const first = p.assets[0]!
    return {
      label: p.assets.length > 1 ? ko.infoPointMany(first.assetNo, p.assets.length - 1) : first.assetNo,
      // 보이는 글은 사건의 말 없이(카드 이름이 무엇이 끝나는지 말한다, 13-224), 읽는 글은 "만료 n일 전"
      left: daysLeftText(ko.dayEvent.expire, p.days, '', 'bare'),
    }
  }
  // 글자 상자의 가로 범위 — 점에서 오른쪽으로(left -7px), 오른쪽 끝 점(is-end)은 왼쪽으로 편다. 틈은 오른쪽 끝에 더한다
  const spanAt = (width: number) => (p: WarrantyPoint): LabelSpan => {
    const t = text(p)
    const w = Math.max(textPx(t.label, true), textPx(t.left, false)) + TL_GAP_PX
    const at = (pos(p.days) / 100) * width
    return end(p.days) ? { from: at + 7 - w, to: at + 7 } : { from: at - 7, to: at - 7 + w }
  }
  const narrow = labeledPoints(points, spanAt(TL_NARROW_PX))
  const wide = labeledPoints(points, spanAt(TL_WIDE_PX))
  return (
    <section className="info-card assets__card assets__card--warranty" aria-labelledby="assets-info-warranty">
      <header className="info-card__head">
        <h2 id="assets-info-warranty" className="info-card__title">{ko.colWarranty}</h2>
        {figures.warrantyNone > 0 && <p className="info-card__note">{ko.infoWarrantyNote(figures.warrantyNone)}</p>}
      </header>
      {points.length === 0 && beforeSpan === 0 && afterSpan === 0 ? (
        <p className="info-card__empty info-card__empty--chart">{ko.infoEmpty}</p>
      ) : (
        <div className="assets__tl">
          <div className="assets__tl-line" aria-hidden>
            <span className="assets__tl-rule" />
            <span className="assets__tl-today" style={{ left: x(0) }}><span>{ko.infoToday}</span></span>
          </div>
          <ol className="assets__tl-points">
            {points.map((p) => {
              const first = p.assets[0]!
              const { label, left } = text(p)
              const full = daysLeftText(ko.dayEvent.expire, p.days)
              const tone = p.days < 0 ? 'd3' : dayClass(p.days)
              // 좁은 칸 · 넓은 칸 각각의 줄 — 글자가 겹칠 점은 그 칸에서 글자 없이 점 · title 만(R-162)
              const side = narrow.get(p.date) ?? 'none'
              const sideWide = wide.get(p.date) ?? 'none'
              const show = side !== 'none' || sideWide !== 'none'
              return (
                // 오른쪽 끝의 글자는 점 왼쪽으로 펼친다 — 카드 밖으로 넘치지 않게
                <li key={p.date} className={`assets__tl-point is-${side} is-w-${sideWide}${end(p.days) ? ' is-end' : ''}`} style={{ left: x(p.days) }}>
                  <Link href={warrantyHref(first.id)} className={`assets__tl-dot assets__tl-dot--${tone}`}
                    title={`${label} · ${showDate(p.date)} · ${left}`} aria-label={`${label} ${showDate(p.date)} ${full}`} />
                  {show && (
                    <span className="assets__tl-label" aria-hidden>
                      <span className="assets__tl-no">{label}</span>
                      <span className={`dday ${tone}`}>{left}</span>
                    </span>
                  )}
                </li>
              )
            })}
          </ol>
          {(beforeSpan > 0 || afterSpan > 0) && (
            <p className="assets__tl-ends">
              <span>{beforeSpan > 0 ? ko.infoBeyond(beforeSpan) : ''}</span>
              <span>{afterSpan > 0 ? ko.infoBeyond(afterSpan) : ''}</span>
            </p>
          )}
        </div>
      )}
    </section>
  )
}
