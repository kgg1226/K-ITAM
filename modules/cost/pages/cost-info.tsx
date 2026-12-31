import Link from 'next/link'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { ko } from '../locales/ko'
import type { ContractCycle } from '../dto'
import { RENEW_SOON_DAYS, RENEW_URGENT_DAYS, type ContractBarState } from '../rules'
import { ShareBar } from './software-info'

/**
 * 비용 · 계약 월별 탭 인포그래픽형(리뷰 R-156, 03-decisions 13-234, 시안 `pages-info-1212/CostsInfo`).
 * 위 세 카드(실제 지출 · 관리용 월간 비용 · 일회성 몫)와 계약별 기간 막대. 값은 예전 요약 띠 · 계약별 순위와 같은 셈이다 —
 * 이 파일은 그리기만 한다. 그래프는 같은 값을 글자로도 준다(`aria-label` · 막대 안 글자).
 */

export function CostFigures({ paid, accrued, onetime, byCycle, planKrw, label }: {
  paid: bigint
  accrued: bigint
  onetime: bigint
  /** 주기별 관리용 월간 비용과 그 주기의 계약 수 — 0 인 주기는 빼고 온다 */
  byCycle: { cycle: ContractCycle; krw: bigint; n: number }[]
  /** 플랜 단가 줄의 합(13-124) — 총액에서 뺀 나머지가 아니다(리뷰 R-353, `costParts`) */
  planKrw: bigint
  label: string
}) {
  const parts = [
    ...byCycle.map((c) => ({ name: ko.cfCycleName(ko.contractCycle[c.cycle]!, c.n), v: c.krw })),
    // 계약이 아닌 플랜 단가 줄(13-124) — 주기가 없어 회색으로 끝에
    ...(planKrw > 0n ? [{ name: ko.cfPlanPrice, v: planKrw, gray: true }] : []),
  ]
  const onetimePct = accrued > 0n && onetime > 0n ? Math.max(1, Math.round(Number((onetime * 1000n) / accrued) / 10)) : 0
  return (
    <section className="cost-figs" aria-label={label}>
      <section className="info-card" aria-labelledby="cf-paid">
        {/* 정의는 화면 글이 아니라 카드 제목의 title(13-247, 리뷰 R-185) */}
        <h2 id="cf-paid" className="sw-figures__title" title={ko.paidHelp}>{ko.paidLabel}</h2>
        <p className="info-card__big tnum">{won(paid)}</p>
      </section>
      <section className="info-card" aria-labelledby="cf-accrued">
        <h2 id="cf-accrued" className="sw-figures__title" title={ko.accruedHelp}>{ko.accruedLabel}</h2>
        <p className="info-card__big tnum">{won(accrued)}</p>
        {/* 한 덩어리 막대는 큰 숫자와 같은 말이다 — 둘 이상으로 나뉠 때만 */}
        {parts.length >= 2 && <ShareBar parts={parts} label={ko.cfCycleBar} unit={(v) => won(BigInt(v))} />}
      </section>
      <section className="info-card" aria-labelledby="cf-onetime">
        <h2 id="cf-onetime" className="sw-figures__title" title={ko.onetimeHelp}>{ko.onetimeLabel}</h2>
        <p className="info-card__big tnum">{won(onetime)}</p>
        {onetimePct > 0 && (
          <>
            <span className="cost-figs__meter" role="img" aria-label={ko.cfOnetimeBar(onetimePct)}>
              <span style={{ width: `${onetimePct}%` }} />
            </span>
            <p className="cost-figs__share" aria-hidden="true">{ko.cfOnetimeShare(onetimePct)}</p>
          </>
        )}
      </section>
    </section>
  )
}

export type GanttRow = {
  id: string
  name: string
  href: string
  onetime: boolean
  total: bigint
  /** 거래처 · 주기 — 계약이 아닌 플랜 단가 줄은 없다 */
  sub: string | null
  /** 계약 기간과 막대의 상태(03-decisions 13-414) — 계약이 아닌 플랜 단가 줄은 null */
  term: {
    start: string
    end: string
    state: ContractBarState
    /** 이름 아래 상태 글자 — "갱신 9일 전" · "종료" · "해지". 진행 중은 null */
    note: string | null
    /** 막대의 title — 종료일이 지난 자동 갱신 계약만 */
    hint?: string
  } | null
}

/** 범례 — 색 견본 하나에 이름 하나(design-system "차트" 계약별 기간 막대) */
const BAR_LEGEND: [ContractBarState, string][] = [
  ['urgent', ko.cfGanttWithin(RENEW_URGENT_DAYS)],
  ['soon', ko.cfGanttWithin(RENEW_SOON_DAYS)],
  ['live', ko.cfGanttLive],
  ['ended', ko.cfGanttEndedAll],
]

/** 'YYYY-MM' 을 달 번호로 */
const monthIndex = (period: string) => Number(period.slice(0, 4)) * 12 + Number(period.slice(5, 7)) - 1
const monthOfIndex = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`

/**
 * 계약별 기간 막대(시안 "계약별 월간 비용과 기간") — 줄마다 계약 이름 · 거래처 · 주기, 보이는 기간 안의 계약 기간 막대, 기간 합계와 비중.
 * 금액 · 순서 · 링크는 예전 계약별 순위 그대로다. 보이는 기간 밖으로 나간 쪽은 잘라 그린다. 막대 안 글자가 같은 기간을 말한다.
 * 막대 색은 순위가 아니라 갱신일까지 남은 날이다(03-decisions 13-414 · 리뷰 R-369). 색만으로 말하지 않게 범례와 상태 글자를 함께 둔다.
 */
export function CostGantt({ rows, from, to, label }: { rows: GanttRow[]; from: string; to: string; label: string }) {
  const start = monthIndex(from)
  const n = monthIndex(to) - start + 1
  const total = rows.reduce((s, r) => s + r.total, 0n)
  const ticks = Array.from({ length: n }, (_, i) => monthOfIndex(start + i))
  return (
    <div className="cost-gantt">
      <div className="cost-gantt__head">
        <ul className="cost-gantt__legend" aria-label={ko.cfGanttLegend}>
          {BAR_LEGEND.map(([state, name]) => <li key={state}><i className={`cost-gantt__key cost-gantt--${state}`} aria-hidden="true" />{name}</li>)}
        </ul>
        <p className="cost-gantt__range">{ko.cfGanttHead(showDate(from), showDate(to), won(total))}</p>
      </div>
      <div className="cost-gantt__axis" aria-hidden="true">
        <span />
        <ol className="cost-gantt__ticks" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
          {ticks.map((t, i) => <li key={t}>{t.slice(5)}<span className="cost-gantt__year">{i === 0 || t.endsWith('-01') ? t.slice(0, 4) : ''}</span></li>)}
        </ol>
        <span className="cost-gantt__col">{ko.cfGanttCol}</span>
      </div>
      <ul className="cost-gantt__rows" aria-label={label}>
        {rows.map((r) => {
          const share = total > 0n ? Math.round(Number((r.total * 1000n) / total) / 10) : 0
          const s = r.term ? Math.max(monthIndex(r.term.start), start) : 0
          const e = r.term ? Math.min(monthIndex(r.term.end), start + n - 1) : -1
          return (
            <li key={r.id}>
              <div className="cost-gantt__name">
                <Link href={r.href} title={r.name}>{r.name}</Link>
                {(r.sub || r.onetime || r.term?.note) && (
                  <p>
                    {r.onetime && <span className="tag tag--onetime">{ko.contractCycle.ONETIME}</span>}
                    {r.sub}
                    {r.term?.note && <span className={`cost-gantt__state cost-gantt__state--${r.term.state}`}>{r.term.note}</span>}
                  </p>
                )}
              </div>
              <div className="cost-gantt__track" style={{ backgroundSize: `${100 / n}% 100%` }}>
                {r.term && e >= s && (
                  <span
                    className={`cost-gantt__bar cost-gantt--${r.term.state}`}
                    title={r.term.hint}
                    style={{ left: `${((s - start) / n) * 100}%`, width: `${((e - s + 1) / n) * 100}%` }}
                  >
                    {ko.cfGanttTerm(showDate(r.term.start), showDate(r.term.end))}
                  </span>
                )}
              </div>
              <div className="cost-gantt__sum">
                <b className="num">{won(r.total)}</b>
                <span className="cost-gantt__share">
                  <span className="cost-gantt__share-bar" style={{ width: `calc(4rem * ${Math.max(2, share) / 100})` }} aria-hidden="true" />
                  <span className="tnum">{ko.cfShare(share)}</span>
                </span>
              </div>
            </li>
          )
        })}
      </ul>
    </div>
  )
}
