import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageAccount, canSeeCost } from '@/core/domain/auth/policy'
import { dayClass, dayText } from '@/core/domain/day'
import { listSoftware, type SoftwareType } from '@/modules/account/reads'
import { SoftwareNew } from '@/modules/account/ui'
import { getTargetCosts } from '../service'
import { monthOf } from '../rules'
import { kstToday } from '@/core/domain/day'
import type { TargetCostDto } from '../dto'
import { seatClass, seatWidth } from '@/core/domain/seat'
import { ko } from '../locales/ko'

const TYPES: SoftwareType[] = ['SAAS', 'INTERNAL', 'PACKAGE']
type Query = { type?: string; q?: string }

function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

const won = (v: string) => Number(v).toLocaleString('ko-KR')

/**
 * 소프트웨어 현황. 좌석은 account(층 1), 비용은 이 모듈이 들고 있어 cost 가 소유한다.
 *
 * **비용 권한이 없으면 비용을 묻지도 않는다** — 호출해 두고 값을 숨기면 404 가 돌아와
 * 화면 전체가 빈다(07-permissions).
 */
export default async function SoftwareListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const showCost = canSeeCost(ctx)
  const canWrite = canManageAccount(ctx)

  const rows = await listSoftware(ctx, {
    type: pick(q.type, TYPES),
    q: q.q?.trim() || undefined,
  })

  let costs = new Map<string, TargetCostDto>()
  if (showCost && rows.length > 0) {
    costs = await getTargetCosts(ctx, rows.map((s) => s.id), monthOf(kstToday()))
  }

  return (
    <section className="software">
      <header className="software__head">
        <h1>{ko.softwareTitle}</h1>
        <p>{showCost ? ko.softwareHelp : ko.softwareHelpNoCost}</p>
      </header>

      {/* 등록은 별도 화면을 만들지 않고 여기서 접었다 편다 — screens.md 의 화면 수. */}
      {canWrite && <SoftwareNew />}

      <form className="software__filter" method="get">
        <div>
          <label htmlFor="type">{ko.colType}</label>
          <select id="type" name="type" defaultValue={q.type ?? ''}>
            <option value="">{ko.filterAll}</option>
            {TYPES.map((t) => (
              <option key={t} value={t}>
                {ko.softwareType[t]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="q">{ko.search}</label>
          <input id="q" name="q" type="search" defaultValue={q.q ?? ''} placeholder={ko.softwareSearchHint} />
        </div>
        <button type="submit" className="btn">
          {ko.apply}
        </button>
      </form>

      {rows.length === 0 ? (
        <p className="empty">{ko.softwareEmpty}</p>
      ) : (
        <ul className="software__list">
          {rows.map((s) => {
            const c = costs.get(s.id)
            return (
              <li key={s.id} className="software__card">
                <div className="software__card-head">
                  <Link href={`/${locale}/software/${s.id}`}>{s.name}</Link>
                  <span className="tag tag--quiet">{ko.softwareType[s.type]}</span>
                  {s.vendor && <span className="software__vendor">{s.vendor}</span>}
                </div>

                <div className="software__plans">
                  {s.plans.length === 0 ? (
                    <p className="empty">{ko.noPlan}</p>
                  ) : (
                    s.plans.map((p) => (
                      <div key={p.id} className="seat">
                        <div className="seat__row">
                          <span className="seat__name">{p.name}</span>
                          <span className="seat__count num">
                            {/*
                              상한이 없으면 `12 / 무제한` 으로 적고 막대를 그리지 않는다
                              (screens.md). 좌석이 아니라 **이용자 수**를 센다 —
                              뷰어는 좌석을 소비하지 않아 used 가 늘 0 이다.
                            */}
                            {p.seatTotal === null
                              ? `${p.members} / ${ko.seatUnlimited}`
                              : `${p.used} / ${p.seatTotal}`}
                            {p.over > 0 && (
                              <span className="tag tag--warn">
                                {ko.seatOver} {p.over}
                              </span>
                            )}
                          </span>
                        </div>
                        {p.seatTotal !== null && (
                          <span className="seat__bar">
                            <span
                              className={seatClass(p.used, p.seatTotal)}
                              style={{ width: `${seatWidth(p.used, p.seatTotal)}%` }}
                            />
                          </span>
                        )}
                      </div>
                    ))
                  )}
                </div>

                <dl className="software__facts">
                  <div>
                    <dt>{ko.colAccounts}</dt>
                    <dd className="num">{s.accountCount}</dd>
                  </div>
                  {showCost && (
                    <>
                      <div>
                        <dt>{ko.monthlyCost}</dt>
                        <dd className="num">
                          {c ? won(c.monthlyKrw) : '—'}
                          {/* 해지하면 월 비용이 0 이 된다. 왜 0 인지 함께 적는다 — screens.md */}
                          {c?.terminatedOn && (
                            <span className="tag tag--warn">
                              {ko.terminated} {c.terminatedOn}
                            </span>
                          )}
                        </dd>
                      </div>
                      {c && BigInt(c.onetimeKrw) > 0n && (
                        <div>
                          <dt>{ko.onetimeLabel}</dt>
                          <dd className="num software__onetime">{won(c.onetimeKrw)}</dd>
                        </div>
                      )}
                      <div>
                        <dt>{ko.colRenew}</dt>
                        <dd className="nowrap">
                          {c?.renewOn ?? '—'}
                          {c?.renewDays !== null && c?.renewDays !== undefined && (
                            <span className={`dday ${dayClass(c.renewDays)}`}>
                              {c.renewDays < 0
                                ? `${ko.overdue} ${-c.renewDays}${ko.daysUnit}`
                                : dayText(c.renewDays)}
                            </span>
                          )}
                        </dd>
                      </div>
                    </>
                  )}
                </dl>
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
