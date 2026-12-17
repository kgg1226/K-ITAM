import Link from 'next/link'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { softwareHref } from '@/core/ui/links'
import type { IdleSeatsFinanceDto } from '../dto'
import { ko } from '../locales/ko'
import { ShareBar } from './software-info'
import { SeatGauge } from '@/core/ui/seat-gauge'

const t = ko.finx.idle

/**
 * 소프트웨어 미사용 시트 비용 인포그래픽형(리뷰 R-157, 03-decisions 13-234, 시안 `pages-info-1212/IdleSeatsInfo`).
 * 값은 서버가 준 그대로(`IdleSeatsFinanceDto`) — 이 파일은 그리기만 한다. 그래프는 같은 값을 글자로도 준다(`aria-label`).
 */

/** 범주 막대에 이름을 따로 그리는 앞 여섯 — 나머지는 회색 "그 외 n개" 하나(README 공통 판단 4) */
const SHOWN = 6

/**
 * 위 카드 둘 — 미사용 비용 누계(플랜별 범주 막대) · 이번 달 미사용 비용(지난달 금액). 금액이 보일 때만 그린다(README 공통 판단 3).
 * 시안의 셋째 "미사용 시트" 카드는 그리지 않는다 — 상단 요약은 금액만 둔다(13-208).
 */
export function IdleFigures({ d }: { d: IdleSeatsFinanceDto }) {
  if (d.totalKrw === undefined) return null
  const withKrw = d.plans.filter((p) => p.krw !== undefined && BigInt(p.krw) > 0n)
    .sort((a, b) => (BigInt(b.krw!) > BigInt(a.krw!) ? 1 : BigInt(b.krw!) < BigInt(a.krw!) ? -1 : 0))
  const rest = withKrw.slice(SHOWN)
  const parts = [
    ...withKrw.slice(0, SHOWN).map((p) => ({ name: p.label, v: BigInt(p.krw!) })),
    ...(rest.length > 0 ? [{ name: t.figOther(rest.length), v: rest.reduce((s, p) => s + BigInt(p.krw!), 0n), gray: true }] : []),
  ]
  // 지난달 — 추이에서 이번 달 바로 앞, 기록이 있는 달일 때만
  const trend = d.trend ?? []
  const last = trend[trend.length - 1]
  const prev = trend.length >= 2 && trend[trend.length - 2]!.recorded ? trend[trend.length - 2]! : null
  return (
    <section className="cost-figs idle-figs" aria-label={t.figsLabel}>
      <section className="info-card" aria-labelledby="idle-total">
        <h2 id="idle-total" className="sw-figures__title">{t.figTotal}</h2>
        <p className="info-card__big tnum">{won(d.totalKrw)}</p>
        {/* 한 덩어리 막대는 큰 숫자와 같은 말이다 — 둘 이상으로 나뉠 때만 */}
        {parts.length >= 2 && <ShareBar parts={parts} label={t.figTotalBar} unit={(v) => won(BigInt(v))} />}
        <p className="sw-figures__sub">{t.figTotalSub(d.months, d.plans.length)}</p>
      </section>
      {d.now && (
        <section className="info-card" aria-labelledby="idle-now">
          <h2 id="idle-now" className="sw-figures__title">{t.nowTitle}</h2>
          <p className="info-card__big tnum">{won(d.now.krw)}</p>
          {last && <p className="sw-figures__sub">{prev ? t.figPrev(showDate(last.period), won(prev.krw)) : showDate(last.period)}</p>}
        </section>
      )}
    </section>
  )
}

/**
 * 플랜별 시트 사용 현황 — 플랜 카드 하나에 시트 격자(사용 · 미사용 · 상한), 오른쪽 누계 금액, 이어진 달 3개월 이상이면 "정리 권고"(13-207).
 * 미사용이 0 인 플랜은 빼고, 모두 0 이면 한 줄로 대신한다(README 화면별 판단). 카드를 누르면 그 플랜의 계정 목록.
 */
export function IdlePlanCards({ d, locale }: { d: IdleSeatsFinanceDto; locale: string }) {
  const plans = d.plans.filter((p) => p.idle > 0)
  return (
    <section className="fin-page__card" aria-labelledby="fin-idle-bars">
      <div className="fin-page__head">
        <h2 id="fin-idle-bars">{t.barsTitle}</h2>
      </div>
      {plans.length === 0 ? <p className="info-card__empty">{t.noIdle}</p> : (
        <ul className="idle-plans">
          {plans.map((p) => (
            <li key={p.planId}>
              <Link className="idle-plan" href={softwareHref(locale, p.softwareId, { plan: p.planId })}>
                <span className="idle-plan__name" title={p.label}>{p.label}</span>
                <span className="idle-plan__sub">
                  {[p.teams, p.streak > 0 ? t.streak(p.streak) : null].filter(Boolean).join(' · ')}
                  {p.streak >= 3 && <span className="tag tag--warn">{t.cleanup}</span>}
                </span>
                {p.krw !== undefined && (
                  <span className="idle-plan__sum">
                    <b className="tnum">{won(p.krw)}</b>
                    <small>{t.cardTotal}</small>
                  </span>
                )}
                <span className="idle-plan__seats">
                  {p.cap !== null && <SeatGauge used={p.used} total={p.cap} label={ko.infoSeatsBar(p.used, p.cap, Math.max(0, p.used - p.cap))} />}
                  <span className="idle-plan__line">{t.seatLine(p.used, p.idle, p.cap)}</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
