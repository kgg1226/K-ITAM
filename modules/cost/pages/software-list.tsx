import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { canManageAccount, canSeeField } from '@/core/domain/auth/policy'
import { dayClass, daysLeftText } from '@/core/domain/day'
import { DaysLeftBare } from '@/core/ui/days-left'
import { REVIEW_FILTERS, canSeePlanPrice, getAssignChoices, listSeatSkuChoices, listSoftware, listUnlistedApps, managerFilterOf, reviewFilterOf, softwareSeatSkuOf, type SoftwareType } from '@/modules/account/reads'
import { uuidOrUndefined } from '@/core/http/page-guard'
import { AssignBlock, SOFTWARE_REVIEW_WORDS, SoftwareNew, UNLISTED_APPS_WORDS as unlistedWords, UnlistedApps } from '@/modules/account/ui'
import { getTargetCosts } from '../service'
import { addMonths, monthOf, renewSoon, RENEW_SOON_DAYS, softwareMark } from '../rules'
import { kstToday } from '@/core/domain/day'
import type { TargetCostDto } from '../dto'
import { PageHead } from '@/core/ui/page-head'
import { PersonSub } from '@/core/ui/person-sub'
import { FilterBar } from '@/core/ui/filter-bar'
import { StatusFilter } from '@/core/ui/status-filter'
import { WorkCondition } from '@/core/ui/work-condition'
import { SoftwareFigures } from './software-info'
import { AssignName, ClickRow } from './software-rows'
import { SeatGauge } from '@/core/ui/seat-gauge'
import { appendKeep, filterSentence, passes, pickMany, pickOp, queryText, type QueryValue } from '@/core/domain/multi-filter'
import { showDate } from '@/core/ui/date'
import { seatFlags, seatSum } from '@/core/domain/seat'
import { ko } from '../locales/ko'
import { common, managerText } from '@/core/locales/ko'
import { won } from '@/core/domain/money-view'
import { fields } from '../visibility'
import { accountListHref, personHref, softwareHref, softwareListHref } from '@/core/ui/links'

const TYPES: SoftwareType[] = ['SAAS', 'INTERNAL', 'PACKAGE']
/**
 * 필터 버튼(03-decisions 13-3, 05-questions U12-2 (가)) — 전체(값 없음) · 갱신 임박 · 좌석 초과 · 빈 좌석 많음.
 * "좌석 한도 도달" 은 없앴다(13-65, 리뷰 R-48) — 예전 주소의 `state=full` 은 모르는 값이라 버려진다(`pickMany`).
 */
type State = 'renew' | 'over' | 'idle'
/**
 * 필터 버튼은 여럿 고른다(R-36) — `state=over&state=idle`, 묶음 `stateOp=and`(한 소프트웨어가 여러 상태를 함께 가질 수 있다).
 * `assign` 은 우측 할당 영역을 연 소프트웨어(S-7) — 여닫기를 주소가 맡아 거르기를 바꿔도 열린 채 남는다.
 */
type Query = {
  type?: string; q?: string; managerLeft?: string; managerId?: string; state?: QueryValue; stateOp?: QueryValue; new?: string; assign?: string; apps?: string
  /** 보안 검토(03-flows 35 · 리뷰 R-239) — none · conditional · hold */
  review?: string
  // 예전 카드 · 목록 보기의 `view` 는 받아도 버린다 — 목록 하나만 둔다(03-decisions 13-251, 리뷰 R-189)
}

/** 거르기 조건을 그대로 든 검색 문자열 — 등록 폼 · 할당 영역을 열고 닫아도 거른 목록이 그대로다. */
function keepQuery(q: Query): string {
  const { type, q: search, managerLeft, managerId, state, stateOp, new: open, assign, review } = q
  return appendKeep(new URLSearchParams(), { type, q: search, managerLeft, managerId, review, state, stateOp, new: open, assign }).toString()
}

function withQuery(path: string, q: Query): string {
  const qs = keepQuery(q)
  return qs ? `${path}?${qs}` : path
}

/** 원장에 없는 앱 구획 질의 값(`apps`) — 다른 필터 링크는 이 값을 이어받지 않는다(펼침은 그 링크로 온 한 번) */
function withApps(href: string, apps: 'open' | 'hidden'): string {
  return `${href}${href.includes('?') ? '&' : '?'}apps=${apps}`
}

function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

/** 갱신일까지 남은 날 — "갱신 31일 전 · 오늘 갱신 · 갱신 31일 지남"(요약 카드, 03-decisions 13-104). 표의 갱신일 열은 사건의 말을 뺀 `DaysLeftBare`(13-224) */
function renewText(days: number): string {
  return daysLeftText(ko.dayEvent.renew, days)
}

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.softwareTitle }

/**
 * 소프트웨어 현황 — **표 + 우측 할당 영역, 위에 요약 카드**(03-decisions ⑩ S-3 · S-7, step-U U-12d, 정본 Ex03).
 * 좌석은 account(층 1), 비용은 이 모듈이 들고 있어 cost 가 소유한다.
 *
 * **월 환산 칸이 숨김이면 비용을 묻지도 않는다** — 호출해 두고 값을 숨기면 404 가 돌아와 화면 전체가 빈다.
 * 칸은 `cost` 조회 권한이 아니라 정보 공개 범위 `cost.amount` 로 판정한다 — 권한이 있으면 늘 보이고, 없어도
 * 최고 관리자가 공개하면 보인다(07-permissions, 05-questions X-1).
 *
 * 할당 영역은 상세와 **같은 묶음**을 `account/ui.ts` 로 가져온다(04-usage-feedback 14). 행(이름 버튼 포함)을 누르면 열고 다시 누르면 닫는다
 * (04-ui "펼침 · 팝업", 03-decisions 13-251) — 여닫기는 주소 `?assign=` 가 맡는다. 쓰기 권한이 없으면 행이 상세로 간다.
 * 해제는 상세에서 한다 — 목록에 계정 표를 펼치지 않는다(screens.md). 카드 보기는 없앴다(13-251).
 */
export default async function SoftwareListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const raw = await props.searchParams
  // 글자 조건은 공용 함수로 읽는다 — 같은 이름이 여럿이면 첫 값, 널 문자 제거(13-425 ④ · 리뷰 R-382)
  const q = { ...raw, q: queryText(raw.q) }
  const listPath = softwareListHref(locale)
  const showCost = canSeeField(ctx, fields.amount)
  const canWrite = canManageAccount(ctx)
  const thisMonth = monthOf(kstToday())
  // 관리 책임자로 거르기(임직원 상세 "관리하는 소프트웨어 n개" 에서 옴) — 이름이 보이지 않으면 service 가 무시한다
  const managerId = managerFilterOf(ctx, uuidOrUndefined(q.managerId))
  // 보안 검토(13-285 ③) — 목록 값은 누구나(소프트웨어 조회와 같다). 모르는 값은 무시한다
  const review = reviewFilterOf(q.review)

  const [all, choices, unlisted] = await Promise.all([
    listSoftware(ctx, {
      type: pick(q.type, TYPES),
      q: q.q?.trim() || undefined,
      // 관리 책임자 재지정 필요 — 맡은 사람이 퇴사한 소프트웨어만(05-questions U5-7 (나)). 관리하는 사람에게만 보인다
      managerLeft: canWrite && q.managerLeft === '1' ? true : undefined,
      managerId,
      review,
    }),
    // 고를 사람은 한 번만 읽는다 — 행마다 읽지 않는다.
    canWrite ? getAssignChoices(ctx) : Promise.resolve(null),
    // 원장에 없는 앱(03-flows 47 · 리뷰 R-301) — 기능이 꺼졌거나 판정 안 한 줄이 없으면 null(구획 없음)
    listUnlistedApps(ctx),
  ])

  // 이번 달과 지난달 — 지난달은 "월 환산" 카드의 견줄 값 하나에만 쓴다
  let costs = new Map<string, TargetCostDto>()
  let lastCosts = new Map<string, TargetCostDto>()
  if (showCost && all.length > 0) {
    const ids = all.map((s) => s.id)
    ;[costs, lastCosts] = await Promise.all([
      getTargetCosts(ctx, ids, thisMonth),
      getTargetCosts(ctx, ids, addMonths(thisMonth, -1)),
    ])
  }

  /**
   * 필터 버튼(13-3). 위에서 읽은 줄(종류 · 검색 · 재지정 필요로 거른 것)을 그대로 가르므로 **목록과 같은 조건 · 같은 권한**이다.
   * 좌석이 숨김이면 플랜에 좌석 숫자가 없어 좌석 버튼 셋을 그리지 않고, 갱신일이 숨김(비용 칸)이면 갱신 임박을 그리지 않는다 —
   * 숨긴 값을 건수로 알아내지 못하게. 요약 카드도 같은 줄 · 같은 숨김을 따른다.
   */
  const seeSeats = all.some((s) => s.plans.some((p) => p.seatTotal !== undefined))
  const flagsOf = (id: string, plans: (typeof all)[number]['plans']) => ({
    ...seatFlags(plans),
    renew: renewSoon(costs.get(id)?.renewDays),
  })
  const flags = new Map(all.map((s) => [s.id, flagsOf(s.id, s.plans)]))
  const offered: State[] = [...(showCost ? (['renew'] as const) : []), ...(seeSeats ? (['over', 'idle'] as const) : [])]
  // 여러 개 고르기(13-7) — 한 소프트웨어가 갱신 임박이면서 좌석 초과일 수 있어 OR · AND 를 고른다
  const states = pickMany(q.state, offered)
  const stateOp = pickOp(q.stateOp, true)
  const rows = all.filter((s) => passes(states, stateOp, (v) => flags.get(s.id)![v]))
  const stateLabel: Record<State, string> = {
    renew: ko.filterRenewSoon, over: common.seatOverName, idle: ko.filterIdleSeats,
  }
  const countOf = (v: State) => all.filter((s) => flags.get(s.id)![v]).length
  const type = pick(q.type, TYPES)
  // 결과 문장(13-7) — 표 위 한 줄, 고른 조건을 AND · OR 그대로
  const sentence = filterSentence([
    { labels: states.map((v) => stateLabel[v]), op: stateOp },
    { subject: ko.sentenceType, labels: type ? [ko.softwareType[type]] : [], op: 'or' },
    { labels: review ? [SOFTWARE_REVIEW_WORDS.sentence[review]] : [], op: 'or' },
    { labels: canWrite && q.managerLeft === '1' ? [ko.managerLeftFilter] : [], op: 'or' },
    { subject: managerText.sentence, labels: managerId ? [all.find((s) => s.manager?.id === managerId)?.manager?.name ?? managerText.picked] : [], op: 'or' },
    { subject: ko.sentenceSearch, labels: q.q?.trim() ? [`"${q.q.trim()}"`] : [], op: 'or' },
  ], rows.length)

  // ── 요약 띠(S-3 → 13-117) — 필터 버튼과 같은 줄(`all`)을 센다. 누르면 그 버튼만 고른 목록. 합계 · 금액이라 필터 버튼과 기준이 달라 띠로 남는다 ──
  const base: Query = { type: q.type, q: q.q, managerLeft: q.managerLeft, managerId, review, assign: q.assign }
  const onlyState = (v: State) => withQuery(listPath, { ...base, state: v })
  const sums = all.map((s) => seatSum(s.plans))
  const seatTotals = sums.reduce(
    (a, x) => (x.kind === 'limited' ? { used: a.used + x.used, total: a.total + x.total, free: a.free + x.free, over: a.over + x.over } : a),
    { used: 0, total: 0, free: 0, over: 0 },
  )
  const sumKrw = (m: Map<string, TargetCostDto>) => [...m.values()].reduce((a, c) => a + BigInt(c.monthlyKrw), 0n)
  const monthly = sumKrw(costs)
  const diff = monthly - sumKrw(lastCosts)
  const renewing = all
    .map((s) => ({ name: s.name, days: costs.get(s.id)?.renewDays }))
    .filter((r): r is { name: string; days: number } => renewSoon(r.days))
    .sort((a, b) => a.days - b.days)
  const isOnly = (v: State) => states.length === 1 && states[0] === v

  // 우측 할당 영역(S-7) — 연 소프트웨어는 거르기와 따로 찾는다(거른 표에서 빠져도 영역은 남는다)
  const assignTo = canWrite ? all.find((s) => s.id === q.assign) : undefined
  const closeAssign = withQuery(listPath, { ...q, assign: undefined })

  // 등록 창의 "연동 라이선스" 칸(13-351 ①) — 기능 켜짐 · 연결 정보 있음일 때만(등록은 기본 플랜 하나가 저절로 생김)
  const seatNew = canWrite && q.new === '1' ? softwareSeatSkuOf(await listSeatSkuChoices(ctx, null), null) : null

  return (
    <section className="software">
      <Tabs items={tabsOf(ctx, '/software')} current="/software" locale={locale} />
      <PageHead
        title={ko.softwareTitle}
        primary={canWrite ? <Link className="btn btn--primary" href={withQuery(listPath, { ...q, new: '1' })}>{ko.addSoftware}</Link> : undefined}
        // 원장에 없는 앱의 대상 아님 줄로 가는 길은 여기 하나(13-359 ⑦ — n ≥ 1 일 때만, 판정 안 한 줄이 0 이어도)
        more={unlisted && unlisted.excluded.length > 0
          ? [{ label: unlistedWords.hiddenMenu(unlisted.excluded.length), href: withApps(withQuery(listPath, q), 'hidden') }]
          : undefined}
      />

      {/* 등록은 별도 화면을 만들지 않고 머리 아래에서 연다 — screens.md 의 화면 수. 주 버튼이 `?new=1` 로 연다(S-2) */}
      {canWrite && q.new === '1' && <SoftwareNew closeHref={withQuery(listPath, { ...q, new: undefined })} showPrice={canSeePlanPrice(ctx)} seatSku={seatNew?.choices ?? null} />}

      {/*
        위 세 카드(인포그래픽형, 리뷰 R-154 · 시안 SoftwareInfo) — 예전 요약 띠와 같은 값 · 같은 줄(`all`) · 같은 숨김. 제목을 누르면 예전 띠와 같은 곳
      */}
      {(showCost || seeSeats) && all.length > 0 && (
        <SoftwareFigures
          rows={all.map((s) => ({ id: s.id, name: s.name, seat: seatSum(s.plans), over: flags.get(s.id)!.over }))}
          costs={costs} showCost={showCost} seeSeats={seeSeats} monthly={monthly}
          diffText={lastCosts.size === 0 ? null : diff === 0n ? ko.cardMonthlySame : ko.cardMonthlyDiff(`${diff > 0n ? '+' : ''}${won(diff)}`)}
          costsHref={`/${locale}/costs`} overHref={onlyState('over')} renewHref={onlyState('renew')} overCount={countOf('over')} overCurrent={isOnly('over')} renewCurrent={isOnly('renew')}
        />
      )}

      {/* 원장에 없는 앱 n(screens "원장에 없는 앱") — 필터 · 검색을 걸지 않는다. 재검토 줄 링크(`?apps=open`)면 펼친 채, ⋯ 메뉴(`?apps=hidden`)면 대상 아님 줄만 */}
      {unlisted && (
        <UnlistedApps
          data={unlisted} open={q.apps === 'open'} hidden={q.apps === 'hidden'} closeHref={withQuery(listPath, q)}
          showPrice={canSeePlanPrice(ctx)}
        />
      )}

      {/*
        필터 줄(13-118) — 필터 버튼 · 종류 · 책임자 퇴사 체크 · 검색을 한 줄에. 고르면 곧바로 거른다("적용" 버튼 없음, S-1).
        720px 아래에서는 종류 · 체크를 "거르기 n" 으로 접는다 — 고른 것이 있으면 펼친 채
      */}
      <FilterBar
        label={ko.softwareTitle}
        buttons={offered.length > 0 && (
          <StatusFilter
            path={listPath} param="state" selected={states} op={stateOp} overlappable label={ko.softwareTitle}
            keep={{ type: q.type, q: q.q, managerLeft: q.managerLeft, managerId, review, assign: q.assign }}
            disableEmpty
            items={[
              { value: null, label: ko.filterAll, count: all.length },
              ...offered.map((v) => ({ value: v, label: stateLabel[v], count: countOf(v) })),
            ]}
          />
        )}
        keep={{ state: states, stateOp: states.length > 0 && stateOp === 'and' ? 'and' : undefined, managerId, assign: q.assign }}
        picked={[Boolean(q.type), Boolean(review), canWrite && q.managerLeft === '1'].filter(Boolean).length}
        search={(
          <div>
            <label htmlFor="q">{ko.search}</label>
            <input id="q" name="q" type="search" defaultValue={q.q ?? ''} placeholder={ko.softwareSearchHint} />
          </div>
        )}
      >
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
        {/* 보안 검토(13-285 ③) — 새 태그 · 열 없이 기존 선택 칸에 값만 더한다 */}
        <div>
          <label htmlFor="review">{SOFTWARE_REVIEW_WORDS.filter}</label>
          <select id="review" name="review" defaultValue={review ?? ''}>
            <option value="">{ko.filterAll}</option>
            {REVIEW_FILTERS.map((v) => <option key={v} value={v}>{SOFTWARE_REVIEW_WORDS.values[v]}</option>)}
          </select>
        </div>
        {canWrite && (
          <div className="software__check">
            <input id="managerLeft" name="managerLeft" type="checkbox" value="1" defaultChecked={q.managerLeft === '1'} />
            <label htmlFor="managerLeft">{ko.managerLeftFilter}</label>
          </div>
        )}
      </FilterBar>

      {/* 관리 책임자는 선택 칸이 없는 주소 조건 — 결과 문장 끝 "필터 해제" 가 그 조건만 해제한다(filter-keep-0101 3절, 13-439 · 리뷰 R-400) */}
      {sentence && (managerId
        ? <WorkCondition text={sentence} clearHref={withQuery(listPath, { ...base, managerId: undefined, state: states, stateOp: states.length > 0 && stateOp === 'and' ? 'and' : undefined })} />
        : <p className="filter-sentence" aria-label={ko.filterOp.sentenceLabel}>{sentence}</p>)}

      {/* 우측 할당 영역은 소프트웨어를 고른 뒤에만(13-63 원칙 ③) — 고르기 전에는 표가 줄 전체를 쓴다 */}
      <div className={`software__layout${assignTo ? ' software__layout--assign' : ''}`}>
        {rows.length === 0 ? (
          <p className="empty">{ko.softwareEmpty}</p>
        ) : (
          // 좁은 화면에서 옆으로 넘기는 표 — 키보드로도 넘길 수 있게 이름 붙은 영역에 초점을 준다(Modern Web Guidance "responsive-table")
          <div className="table-scroll" role="region" aria-label={ko.softwareTitle} tabIndex={0}>
            <table className="software__table">
              <thead>
                <tr>
                  <th scope="col">{ko.colSoftwareName}</th>
                  <th scope="col">{ko.colUsersSeats}</th>
                  <th scope="col">{ko.colPlanShort}</th>
                  {showCost && <th scope="col" className="num">{ko.colMonthly}</th>}
                  {showCost && <th scope="col">{ko.colRenew}</th>}
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => {
                  const c = costs.get(s.id)
                  const sum = seatSum(s.plans)
                  const f = flags.get(s.id)!
                  const open = assignTo?.id === s.id
                  // 행을 누르면 — 쓰기 권한이 있으면 할당 영역 여닫기, 없으면 상세(03-decisions 13-251, 리뷰 R-189). 판정은 서버가 한다(canWrite)
                  const toggle = open ? closeAssign : `${withQuery(listPath, { ...q, assign: s.id })}#assign-panel`
                  return (
                    <ClickRow key={s.id} href={canWrite ? toggle : softwareHref(locale, s.id)} current={open}>
                      {/* 행 머리 — 다른 칸이 어느 소프트웨어의 값인지 읽기 프로그램이 함께 읽는다 */}
                      <th scope="row">
                        <div className="software__name">
                          <span className="software__mark" aria-hidden="true">{softwareMark(s.name)}</span>
                          <div>
                            {canWrite
                              ? <AssignName href={toggle} open={open}>{s.name}</AssignName>
                              : <Link href={softwareHref(locale, s.id)}>{s.name}</Link>}
                            {/* 종류 · "책임자 {이름}" — 정보 공개 범위 software.manager(screens.md "소프트웨어 현황", 단계 U-5) */}
                            <p className="software__sub">
                              {ko.softwareType[s.type]}
                              {s.manager && <> · {ko.managerShort} <Link href={personHref(locale, s.manager.id)}>{s.manager.name}</Link></>}
                              {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다 */}
                              {s.manager?.sub && <PersonSub {...s.manager.sub} locale={locale} />}
                              {s.manager?.left && <span className="tag tag--warn">{ko.managerLeftFilter}</span>}
                            </p>
                          </div>
                        </div>
                      </th>
                      <td>
                        {/* 상한 있는 플랜의 합 — 플랜별은 상세에서 본다. 좌석이 숨김이면 숫자 · 막대가 오지 않는다(단계 U-4) */}
                        {sum.kind === 'limited' ? (
                          <div className="seat">
                            <span className="seat__count num">
                              {/* 이용 좌석 → 그 소프트웨어로 거른 계정 관리(step-U 연결 이동 표) */}
                              <Link href={accountListHref(locale, { softwareId: s.id, view: 'all' })}>{sum.used} / {sum.total}</Link>
                              {/* 한 플랜이라도 넘기면 글자로 알린다 — 막대 색만으로는 알 수 없다. 꽉 찬 것은 알리지 않는다(13-65) */}
                              {f.over && <span className="seat__over">{ko.cardOver(sum.over)}</span>}
                            </span>
                            {/* 게이지(13-251) — 같은 뜻을 숫자 · "n시트 초과" 가 말한다 */}
                            <SeatGauge used={sum.used} total={sum.total} />
                          </div>
                        ) : sum.kind === 'unlimited' ? (
                          // 상한이 없으면 `12 / 무제한` 으로 적고 막대를 그리지 않는다(screens.md) — 좌석이 아니라 이용자 수를 센다
                          <Link className="num" href={accountListHref(locale, { softwareId: s.id, view: 'all' })}>{sum.members} / {ko.seatUnlimited}</Link>
                        ) : (
                          '—'
                        )}
                      </td>
                      {/* 기본 플랜은 이름을 숨긴다(03-decisions 13-74 · 13-123, 리뷰 R-38) — 따로 둔 플랜만 적고, 없으면 "플랜 없음" */}
                      <td className="software__plan">
                        {(() => {
                          const named = s.plans.filter((p) => !p.isDefault)
                          return named.length === 0 ? ko.noPlanShort
                            : named.length === 1 ? (named[0]!.name ?? '—')
                            : ko.planMore(named[0]!.name ?? '—', named.length - 1)
                        })()}
                      </td>
                      {showCost && (
                        <td className="num">
                          {c ? won(c.monthlyKrw) : '—'}
                          {/* 해지하면 월 환산이 0 이 된다. 왜 0 인지 함께 적는다 — screens.md */}
                          {c?.terminatedOn && <span className="tag tag--warn">{ko.terminated} {showDate(c.terminatedOn)}</span>}
                          {c && BigInt(c.onetimeKrw) > 0n && (
                            <span className="software__onetime">{ko.onetimeLabel} {won(c.onetimeKrw)}</span>
                          )}
                        </td>
                      )}
                      {showCost && (
                        <td className="nowrap">
                          <span className="num">{showDate(c?.renewOn)}</span>
                          {/* 열 이름이 "갱신일" 이라 사건의 말은 뺀다 — "31일 전"(03-decisions 13-224). 위 카드의 줄은 그대로 "갱신 31일 전" */}
                          {c?.renewDays !== null && c?.renewDays !== undefined && (
                            <span className={`dday ${dayClass(c.renewDays)}`}><DaysLeftBare event={ko.dayEvent.renew} days={c.renewDays} /></span>
                          )}
                        </td>
                      )}
                    </ClickRow>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        {assignTo && choices && (
          <aside id="assign-panel" className="software__panel" aria-label={ko.assignPanelLabel}>
            <div className="software__panel-head">
              <h2>{ko.assignPanelTitle(assignTo.name)}</h2>
              {/* 상세로 가는 길 — 이름이 할당 영역을 여는 버튼이 되어 여기로 옮긴다(13-251) */}
              <Link className="software__panel-detail" href={softwareHref(locale, assignTo.id)}>{ko.assignDetail}</Link>
              <Link className="icon-btn" href={closeAssign} scroll={false} aria-label={ko.assignClose}>×</Link>
            </div>
            {/* 소프트웨어를 바꾸면 고른 사람 · 플랜을 비운다 — 다른 소프트웨어에 그대로 붙지 않게 */}
            <AssignBlock
              key={assignTo.id}
              softwareId={assignTo.id}
              // 좌석 수는 보일 때만 온다 — 넘게 되면 할당 묶음이 시트 상한 줄을 세우고 단추를 끈다(13-223)
              plans={assignTo.plans.map((p) => ({ id: p.id, name: p.name ?? '—', used: p.used, seatTotal: p.seatTotal, isDefault: p.isDefault }))}
              choices={choices}
              closeHref={closeAssign}
            />
          </aside>
        )}
      </div>
    </section>
  )
}
