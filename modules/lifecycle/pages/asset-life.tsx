import type { ReactNode } from 'react'
import { showDate } from '@/core/ui/date'
import type { AssetDay } from '@/core/slots'
import type { AssetLifeDto } from '../dto'
import { lifeAxis, lifeAxisStart, lifeBand, lifeElapsedPct, lifeMarkText, lifeMissingWords, lifeSpanText, type LifeStatus } from '../rules'
import { ko } from '../locales/ko'

/** 상태 → 범주색 짝(13-252 ② — 대시보드 하드웨어 도넛과 같은 짝: 사용 중 c1 · 수리 중 c2 · 초기화 필요 c3 · 재고 cg) */
const TONE: Record<LifeStatus, string> = { IN_USE: 'c1', REPAIR: 'c2', WIPE_REQUIRED: 'c3', IN_STOCK: 'cg' }

/**
 * 자산 상세 "라이프사이클" 구획(03-decisions 13-252 · 리뷰 R-190, 규격 `docs/design/mockup/lifecycle-1217/README.md`) — 예전 "끝나는 날" 자리.
 *
 * - 지난 기간은 상태 구간 띠(이력 `asset_event` 로 만든 구간, `lifeBand`), 오늘 뒤는 남은 기간 선과 끝나는 날 ◆(`lifeAxis`).
 * - 취득일(cost) · 보안 지원 종료(eol)는 위 층 값이라 core 의 `assetDaysOf` 로 받아 온다(04-architecture `assetDays`) — 이 화면은 그 모듈을 모른다.
 * - 띠 구간의 상태 · 기간은 `title` 과 읽기 프로그램용 글로 둔다. 색만으로 가르지 않도록 범례가 상태 이름을 글로 적는다.
 * - 화면 글은 13-247 대로 — 설명 문장을 두지 않는다. 무상 수리 · 내용연수 정의는 ◆ 이름의 `title` 이다.
 */
export function AssetLife({
  life, days, warrantyUntil, eolUntil, lostLabel, disposedLabel, children,
}: {
  life: AssetLifeDto
  /** 위 층 모듈의 날 — `start` 는 취득일, `end` 는 ◆ */
  days: AssetDay[]
  warrantyUntil: string | null
  eolUntil: string | null
  lostLabel: string
  disposedLabel: string
  /** 구획 아래에 붙는 칸(교체 안 함) */
  children?: ReactNode
}) {
  const acquiredDay = days.find((d) => d.role === 'start')
  const acquired = acquiredDay?.day ?? null
  const start = lifeAxisStart(acquired, life.registeredOn)
  const band = lifeBand(start, life.current, life.changes)
  const ends = [
    { key: 'warranty', label: ko.lifeWarranty, day: warrantyUntil, help: ko.endWarrantyHelp },
    { key: 'eol', label: ko.lifeEol, day: eolUntil, help: ko.endEolHelp },
    ...days.filter((d) => d.role === 'end').map((d) => ({ key: d.key, label: d.label, day: d.day, help: d.help })),
  ]
  const axis = lifeAxis(start, band, ends)
  // 지난 ◆ — 무상 수리는 할 일이 없어 테두리만 · 회색 글자(13-409 · 리뷰 R-362), 내용연수 · 보안 지원 종료는 붉은색
  const pastClass = (m: { key: string; days: number }) => (m.days < 0 ? (m.key === 'warranty' ? ' is-ended' : ' is-past') : '')
  const helpOf = new Map(ends.map((e) => [e.key, e.help]))
  const elapsed = lifeElapsedPct(acquired, life.usefulLifeYears)
  // 빠진 값 — 취득일은 구매 정보가 보이는 사람에게만(숨김이면 날이 오지 않는다), 내용연수는 만료일도 없을 때만(13-263 ②)
  const missing = lifeMissingWords({ acquiredShown: !!acquiredDay, acquired, usefulLifeYears: life.usefulLifeYears, eolUntil })
  const statusName = (s: string) => ko.opStatus[s] ?? s
  const rowsWide = Math.max(1, ...axis.marks.map((m) => m.row.wide + 1))
  const rowsNarrow = Math.max(1, ...axis.marks.map((m) => m.row.narrow + 1))

  return (
    <section className="info-card asset-life" aria-labelledby="asset-life-title">
      <div className="info-card__head">
        <h2 className="info-card__title" id="asset-life-title">{ko.lifeTitle}</h2>
        <p className="info-card__note asset-life__meta">
          {acquired ? ko.lifeAcquired(showDate(acquired)) : ko.lifeRegistered(showDate(life.registeredOn))}
          {life.usefulLifeYears ? <> · {ko.lifeYearsOf(life.usefulLifeYears)}</> : null}
          {elapsed !== null && <> · {ko.lifeElapsed(elapsed)}</>}
          {missing.map((w) => <span key={w}> · {w} <span className="asset-life__missing">{ko.lifeMissing}</span></span>)}
        </p>
      </div>

      <div className="asset-life__chart">
        <div className="asset-life__axis">
          {axis.todayPos !== null && (
            <span className="asset-life__today" style={{ left: `${axis.todayPos}%` }}><span aria-hidden="true">{ko.lifeToday}</span></span>
          )}
          {axis.todayPos !== null && axis.todayPos < 100 && (
            <span className="asset-life__rest" style={{ left: `${axis.todayPos}%` }} aria-hidden="true" />
          )}
          {/* 구간은 날수에 비례해 늘어나되 가장 짧아도 4px · 사이 2px(flex) — 짧은 구간이 이웃을 덮지 않는다 */}
          <ol
            className="asset-life__band" aria-label={ko.lifeBandLabel}
            style={{ left: `${axis.spans[0]?.left ?? 0}%`, width: `${Math.max(0, axis.bandEnd - (axis.spans[0]?.left ?? 0))}%` }}
          >
            {axis.spans.map((p) => {
              const title = ko.lifeSpanTitle(statusName(p.status), showDate(p.from), showDate(p.to))
              const who = p.holder ? life.names[p.holder] : undefined
              return (
                <li
                  key={`${p.from}-${p.status}-${p.holder ?? ''}`}
                  className={`asset-life__span is-${TONE[p.status]}`}
                  style={{ flexGrow: p.width }}
                  title={who ? `${title} · ${who}` : title}
                >
                  {who && <span className="asset-life__who" aria-hidden="true">{who}</span>}
                  <span className="sr-only">{who ? `${title} · ${who}` : title}</span>
                </li>
              )
            })}
          </ol>
          {band.end && (
            // 끝 태그는 줄바꿈하지 않는다 — 막대 끝 뒤에 두되 카드 오른쪽 여백에 들어가지 않으면 막대 끝 안쪽에 오른쪽 정렬(screens/lifecycle 2027-01-01, 13-428 · 리뷰 R-385)
            <span className="asset-life__end" style={{ '--end': `${axis.bandEnd}%` } as React.CSSProperties}>
              <span className="asset-life__end-gap" aria-hidden="true" />
              <span className={`chip chip--${band.end.kind.toLowerCase()}`}>{band.end.kind === 'LOST' ? lostLabel : disposedLabel}</span>
            </span>
          )}
          {axis.marks.map((m) => (
            <span key={m.key} className={`asset-life__diamond${pastClass(m)}`} style={{ left: `${m.pos}%` }} aria-hidden="true" />
          ))}
          {axis.ticks.map((t) => (
            <span key={t.year} className="asset-life__tick" style={{ left: `${t.pos}%` }} aria-hidden="true"><span>{t.year}</span></span>
          ))}
        </div>
        {axis.marks.length > 0 && (
          <ul className={`asset-life__marks is-rw-${rowsWide} is-rn-${rowsNarrow}`}>
            {axis.marks.map((m) => {
              const rel = lifeMarkText(m.days)
              const align = m.pos > 80 ? ' is-right' : m.pos < 20 ? ' is-left' : ''
              return (
                <li
                  key={m.key}
                  className={`asset-life__mark is-rw-${m.row.wide} is-rn-${m.row.narrow}${pastClass(m)}${align}`}
                  style={{ left: `${m.pos}%` }}
                >
                  <span className="asset-life__mark-name" title={helpOf.get(m.key)}>{m.label}</span>
                  <b className="tnum">{showDate(m.day)}</b>
                  <small>{rel}</small>
                </li>
              )
            })}
          </ul>
        )}
      </div>

      {band.totals.length > 0 && (
        <ul className="asset-life__legend" aria-label={ko.lifeLegendLabel}>
          {band.totals.map((t) => (
            <li key={t.status}>
              <span className={`asset-life__swatch is-${TONE[t.status]}`} aria-hidden="true" />
              {statusName(t.status)} <b>{lifeSpanText(t.days)}</b>
            </li>
          ))}
        </ul>
      )}
      {children}
    </section>
  )
}
