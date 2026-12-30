import Link from 'next/link'
import { won } from '@/core/domain/money-view'
import { showDate } from '@/core/ui/date'
import { softwareHref } from '@/core/ui/links'
import type { IdleSeatsFinanceDto } from '../dto'
import { ko } from '../locales/ko'
import { ShareBar } from './software-info'
import { SeatGauge } from '@/core/ui/seat-gauge'
import { idleTop } from '../rules'

const t = ko.finx.idle
const c = ko.finx.idle.cut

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
          <Cuts rows={d.cuts} />
        </section>
      )}
    </section>
  )
}

/**
 * 축소 권고 두 줄(screens/cost 미사용 시트, 03-decisions 13-182 · 13-393 ①, 리뷰 R-337) — 월 결제는 지금 줄일 수 있고(경고색), 연 결제는 다음 갱신 때(안내색).
 * 플랜은 결제 주기 한 번분 금액의 월 환산이 큰 순으로 셋(`idleTop`)과 "그 외 n개"(13-247). 해당 플랜이 없는 줄은 그리지 않는다.
 */
function Cuts({ rows }: { rows: IdleSeatsFinanceDto['cuts'] }) {
  if (rows.length === 0) return null
  const top = idleTop(rows)
  const monthly = top.filter((r) => r.cycle === 'MONTHLY')
  const annual = top.filter((r) => r.cycle === 'ANNUAL')
  const rest = rows.length - top.length
  const krw = (v: string | null | undefined) => (v === undefined ? null : v === null ? c.noFx : won(v))
  const join = (xs: (string | null)[]) => xs.filter(Boolean).join(' · ')
  const lines = [
    monthly.length > 0 && {
      key: 'monthly', head: c.monthly,
      text: join(monthly.map((r) => join([c.seats(r.label, r.seats), r.krw !== undefined ? c.monthlyWon(krw(r.krw)!) : null]))),
    },
    annual.length > 0 && {
      key: 'annual', head: c.annual,
      text: join(annual.map((r) => join([
        c.seats(r.label, r.seats), r.renewOn ? c.annualOn(showDate(r.renewOn)) : null, r.krw !== undefined ? c.annualWon(krw(r.krw)!) : null,
      ]))),
    },
  ].filter((x) => x !== false)
  return (
    <div className="idle-cuts">
      {lines.map((l, i) => (
        <p key={l.key}>
          <b className={`idle-cuts__head idle-cuts__head--${l.key}`}>{l.head}</b> {l.text}
          {/* 셋 밖의 플랜 수는 마지막 줄 끝에 한 번 */}
          {i === lines.length - 1 && rest > 0 && <> · {c.rest(rest)}</>}
        </p>
      ))}
    </div>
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
