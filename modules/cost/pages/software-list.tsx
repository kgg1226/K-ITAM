import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { canManageAccount, canSeeField } from '@/core/domain/auth/policy'
import { dayClass, dayText } from '@/core/domain/day'
import { getAssignChoices, listSoftware, type SoftwareType } from '@/modules/account/reads'
import { AssignBlock, SoftwareNew } from '@/modules/account/ui'
import { getTargetCosts } from '../service'
import { monthOf, renewSoon } from '../rules'
import { kstToday } from '@/core/domain/day'
import type { TargetCostDto } from '../dto'
import { SeatTag } from '@/core/ui/seat-tag'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { HiddenKeep, StatusFilter } from '@/core/ui/status-filter'
import { appendKeep, filterSentence, passes, pickMany, pickOp, type QueryValue } from '@/core/domain/multi-filter'
import { showDate } from '@/core/ui/date'
import { seatClass, seatFlags, seatWidth } from '@/core/domain/seat'
import { ko } from '../locales/ko'
import { common } from '@/core/locales/ko'
import { won } from '@/core/domain/money-view'
import { fields } from '../visibility'

const TYPES: SoftwareType[] = ['SAAS', 'INTERNAL', 'PACKAGE']
/** 필터 버튼(03-decisions 13-3, 05-questions U12-2 (가)) — 전체(값 없음) · 갱신 임박 · 좌석 초과 · 좌석 한도 도달 · 빈 좌석 많음 */
type State = 'renew' | 'over' | 'full' | 'idle'
/** 필터 버튼은 여럿 고른다(R-36) — `state=over&state=idle`, 묶음 `stateOp=and`(한 소프트웨어가 여러 상태를 함께 가질 수 있다) */
type Query = { type?: string; q?: string; managerLeft?: string; state?: QueryValue; stateOp?: QueryValue; new?: string }

/** 거르기 조건을 그대로 든 검색 문자열 — 등록 폼을 열고 닫아도 거른 목록이 그대로다. */
function keepQuery(q: Query): string {
  const { type, q: search, managerLeft, state, stateOp, new: open } = q
  return appendKeep(new URLSearchParams(), { type, q: search, managerLeft, state, stateOp, new: open }).toString()
}

function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

/**
 * 소프트웨어 현황. 좌석은 account(층 1), 비용은 이 모듈이 들고 있어 cost 가 소유한다.
 *
 * **월 비용 칸이 숨김이면 비용을 묻지도 않는다** — 호출해 두고 값을 숨기면 404 가 돌아와 화면 전체가 빈다.
 * 칸은 `cost` 조회 권한이 아니라 정보 공개 범위 `cost.amount` 로 판정한다 — 권한이 있으면 늘 보이고, 없어도
 * 최고 관리자가 공개하면 보인다(07-permissions, 05-questions X-1).
 *
 * 카드마다 할당 묶음이 있다(04-usage-feedback 14). 상세와 **같은 묶음**을 `account/ui.ts` 로 가져온다.
 * 해제는 상세에서 한다 — 목록에 계정 표를 펼치지 않는다(screens.md).
 */
export default async function SoftwareListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const listPath = `/${locale}/software`
  const showCost = canSeeField(ctx, fields.amount)
  const canWrite = canManageAccount(ctx)

  const [all, choices] = await Promise.all([
    listSoftware(ctx, {
      type: pick(q.type, TYPES),
      q: q.q?.trim() || undefined,
      // 관리 책임자 재지정 필요 — 맡은 사람이 퇴사한 소프트웨어만(05-questions U5-7 (나)). 관리하는 사람에게만 보인다
      managerLeft: canWrite && q.managerLeft === '1' ? true : undefined,
    }),
    // 고를 사람은 한 번만 읽는다 — 카드마다 읽지 않는다.
    canWrite ? getAssignChoices(ctx) : Promise.resolve(null),
  ])

  let costs = new Map<string, TargetCostDto>()
  if (showCost && all.length > 0) {
    costs = await getTargetCosts(ctx, all.map((s) => s.id), monthOf(kstToday()))
  }

  /**
   * 필터 버튼(13-3). 위에서 읽은 줄(종류 · 검색 · 재지정 필요로 거른 것)을 그대로 가르므로 **목록과 같은 조건 · 같은 권한**이다.
   * 좌석이 숨김이면 플랜에 좌석 숫자가 없어 좌석 버튼 셋을 그리지 않고, 갱신일이 숨김(비용 칸)이면 갱신 임박을 그리지 않는다 —
   * 숨긴 값을 건수로 알아내지 못하게.
   */
  const seeSeats = all.some((s) => s.plans.some((p) => p.seatTotal !== undefined))
  const flagsOf = (id: string, plans: (typeof all)[number]['plans']) => ({
    ...seatFlags(plans),
    renew: renewSoon(costs.get(id)?.renewDays),
  })
  const flags = new Map(all.map((s) => [s.id, flagsOf(s.id, s.plans)]))
  const offered: State[] = [...(showCost ? (['renew'] as const) : []), ...(seeSeats ? (['over', 'full', 'idle'] as const) : [])]
  // 여러 개 고르기(13-7) — 한 소프트웨어가 갱신 임박이면서 좌석 초과일 수 있어 OR · AND 를 고른다
  const states = pickMany(q.state, offered)
  const stateOp = pickOp(q.stateOp, true)
  const rows = all.filter((s) => passes(states, stateOp, (v) => flags.get(s.id)![v]))
  const stateLabel: Record<State, string> = {
    renew: ko.filterRenewSoon, over: common.seatOverName, full: common.seatFull, idle: ko.filterIdleSeats,
  }
  const type = pick(q.type, TYPES)
  // 결과 문장(13-7) — 표 위 한 줄, 고른 조건을 AND · OR 그대로
  const sentence = filterSentence([
    { labels: states.map((v) => stateLabel[v]), op: stateOp },
    { subject: ko.sentenceType, labels: type ? [ko.softwareType[type]] : [], op: 'or' },
    { labels: canWrite && q.managerLeft === '1' ? [ko.managerLeftFilter] : [], op: 'or' },
    { subject: ko.sentenceSearch, labels: q.q?.trim() ? [`"${q.q.trim()}"`] : [], op: 'or' },
  ], rows.length)

  return (
    <section className="software">
      <PageHead
        title={ko.softwareTitle}
        desc={showCost ? ko.softwareHelp : ko.softwareHelpNoCost}
        primary={canWrite ? <Link className="btn btn--primary" href={`${listPath}?${keepQuery({ ...q, new: '1' })}`}>{ko.addSoftware}</Link> : undefined}
      />

      {/* 등록은 별도 화면을 만들지 않고 머리 아래에서 연다 — screens.md 의 화면 수. 주 버튼이 `?new=1` 로 연다(S-2) */}
      {canWrite && q.new === '1' && <SoftwareNew closeHref={`${listPath}${keepQuery({ ...q, new: undefined }) ? `?${keepQuery({ ...q, new: undefined })}` : ''}`} />}

      {offered.length > 0 && (
        <StatusFilter
          path={listPath} param="state" selected={states} op={stateOp} overlappable label={ko.softwareTitle}
          keep={{ type: q.type, q: q.q, managerLeft: q.managerLeft }}
          items={[
            { value: null, label: ko.filterAll, count: all.length },
            ...offered.map((v) => ({ value: v, label: stateLabel[v], count: all.filter((s) => flags.get(s.id)![v]).length })),
          ]}
        />
      )}

      {/* 고르면 곧바로 거른다 — "적용" 버튼 없음(S-1) */}
      <AutoFilter className="software__filter" label={ko.softwareTitle}>
        <HiddenKeep keep={{ state: states, stateOp: states.length > 0 && stateOp === 'and' ? 'and' : undefined }} />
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
        {canWrite && (
          <div className="software__check">
            <input id="managerLeft" name="managerLeft" type="checkbox" value="1" defaultChecked={q.managerLeft === '1'} />
            <label htmlFor="managerLeft">{ko.managerLeftFilter}</label>
          </div>
        )}
      </AutoFilter>

      {sentence && <p className="filter-sentence" aria-label={ko.filterOp.sentenceLabel}>{sentence}</p>}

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
                {/* 줄마다 "책임자 {이름}" — 정보 공개 범위 software.manager(screens.md "소프트웨어 현황", 단계 U-5) */}
                {s.manager && (
                  <p className="software__manager">
                    {ko.managerShort} {s.manager.name}
                    {s.manager.left && <span className="tag tag--warn">{ko.managerLeftFilter}</span>}
                  </p>
                )}

                <div className="software__plans">
                  {s.plans.length === 0 ? (
                    <p className="empty">{ko.noPlan}</p>
                  ) : (
                    s.plans.map((p) => (
                      // 좌석이 이 사람에게 숨김이면(software.seats) 숫자 · 막대가 오지 않는다 — 이름만 그린다(단계 U-4)
                      p.used === undefined || p.seatTotal === undefined ? (
                        <div key={p.id} className="seat">
                          <div className="seat__row"><span className="seat__name">{p.name ?? '—'}</span></div>
                        </div>
                      ) : (
                      <div key={p.id} className="seat">
                        <div className="seat__row">
                          <span className="seat__name">{p.name ?? '—'}</span>
                          <span className="seat__count num">
                            {/*
                              상한이 없으면 `12 / 무제한` 으로 적고 막대를 그리지 않는다
                              (screens.md). 좌석이 아니라 **이용자 수**를 센다 —
                              뷰어는 좌석을 소비하지 않아 used 가 늘 0 이다.
                            */}
                            {p.seatTotal === null
                              ? `${p.members} / ${ko.seatUnlimited}`
                              : `${p.used} / ${p.seatTotal}`}
                            <SeatTag used={p.used} total={p.seatTotal} />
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
                      )
                    ))
                  )}
                </div>

                <dl className="software__facts">
                  {s.accountCount !== undefined && (
                    <div>
                      <dt>{ko.colAccounts}</dt>
                      <dd className="num">{s.accountCount}</dd>
                    </div>
                  )}
                  {showCost && (
                    <>
                      <div>
                        <dt>{ko.monthlyCost}</dt>
                        <dd className="num">
                          {c ? won(c.monthlyKrw) : '—'}
                          {/* 해지하면 월 비용이 0 이 된다. 왜 0 인지 함께 적는다 — screens.md */}
                          {c?.terminatedOn && (
                            <span className="tag tag--warn">
                              {ko.terminated} {showDate(c.terminatedOn)}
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
                          {showDate(c?.renewOn)}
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

                {choices && (
                  <div className="software__assign">
                    <AssignBlock
                      softwareId={s.id}
                      plans={s.plans.map((p) => ({ id: p.id, name: p.name ?? '—' }))}
                      choices={choices}
                    />
                  </div>
                )}
              </li>
            )
          })}
        </ul>
      )}
    </section>
  )
}
