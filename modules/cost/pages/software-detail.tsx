import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import {
  canDeleteSoftware, canManageAccount, canManageCost, canReadAllAccounts, canReadChangeLog, canSeeCost, canSeeField,
} from '@/core/domain/auth/policy'
import { LinkTabs, type LinkTab } from '@/core/ui/tabs'
import { FilterBar } from '@/core/ui/filter-bar'
import { dayClass, daysLeftText, kstToday } from '@/core/domain/day'
import { pageParam, pageRange } from '@/core/domain/page-range'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import type { MoreItem } from '@/core/ui/more-menu'
import { PageHead } from '@/core/ui/page-head'
import { PersonSub } from '@/core/ui/person-sub'
import { Pager } from '@/core/ui/pager'
import {
  CHIP_ALL, CHIP_NO_PLAN, CHIP_SHARED, SOFTWARE_ACCOUNT_PAGE_SIZE,
  getAssignChoices, getRequestBox, getSoftware, findSoftwareSeatAuto, listSeatHolders, listSeatSkuChoices, listSoftwareAccountPage, softwareSeatSkuOf, type PlanDto,
} from '@/modules/account/reads'
import {
  AccountRows, AssignBlock, ManagerHead, ManagerTransferBox, PlanForm, RequestBox, SoftwareEdit, SoftwareReviewForm, SoftwareReviewMark, SoftwareSeatAuto, SOFTWARE_REVIEW_WORDS,
} from '@/modules/account/ui'
import { PICK_MANAGER } from '@/modules/directory/reads'
import { getSoftwarePlanCosts, findSoftwareRaiseSummary, findSoftwareSummaryCost, getTargetCosts, listContracts, listPlanRenewals } from '../service'
import { jobShares, monthOf, softwareMark, termProgress, topShares } from '../rules'
import { ko } from '../locales/ko'
import { amount, won } from '@/core/domain/money-view'
import { fields } from '../visibility'
import { seatSum } from '@/core/domain/seat'
import { accountListHref, contractHref, contractNewHref, personHref, softwareHref, softwareListHref } from '@/core/ui/links'
import { PlanSummary, planMoreId } from './plan-summary'
import { SidePanel } from './side-panel'
import { RaiseSummary } from './raise-summary'
import { ShareBar } from './software-info'
import { SeatGauge } from '@/core/ui/seat-gauge'

/** 탭 셋(03-decisions 13-54) — 개요 탭은 계정 탭에 합쳤다. 처음 열면 계정 탭이고, 예전 주소 `?tab=overview` 도 계정 탭으로 연다 */
type TabKey = 'accounts' | 'contracts' | 'history'
const FIRST_TAB: TabKey = 'accounts'

type Q = string | string[] | undefined
const one = (v: Q) => (typeof v === 'string' ? v : undefined)

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.softwareDetailTitle }

export default async function SoftwareDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
  /** `plan` · `q` · `page` 는 계정 목록의 칩 · 검색 · 쪽, `do` · `pid` 는 오른쪽 영역에 여는 칸(계정 할당 · 플랜 추가 · 수정 · 삭제) */
  searchParams: Promise<{ tab?: Q; edit?: Q; do?: Q; pid?: Q; plan?: Q; q?: Q; page?: Q }>
}) {
  const ctx = await requireCtx()
  const { locale } = await props.params
  const q = await props.searchParams
  const id = uuidOr404((await props.params).id)
  const base = softwareHref(locale, id)
  // 월 비용 칸은 정보 공개 범위(`cost.amount`)로, 계약 목록 · 플랜별 갱신일은 `cost` 조회 권한으로 본다(05-questions X-1)
  const showAmount = canSeeField(ctx, fields.amount)
  const showContracts = canSeeCost(ctx)
  const canAddContract = canManageCost(ctx)
  // 소프트웨어 · 플랜 편집은 `software` 수정, 계정 할당 · 해제는 그 소프트웨어의 관리 책임자도(07-permissions, 단계 U-5)
  const canEditSoftware = canManageAccount(ctx)
  const canDelete = canDeleteSoftware(ctx)

  const software = await orNotFound(getSoftware(ctx, id))
  const canWrite = software.can.manage
  const canReadAll = canReadAllAccounts(ctx) || software.can.manage

  // 볼 수 없는 것은 묻지 않는다 — 404 가 돌아와 화면이 빈다.
  const [accountPage, contracts, costs, choices, planRenewals, holders, planCost] = await orNotFound(Promise.all([
    // 계정 목록 한 쪽 — 플랜 칩 · 검색으로 거르고 20명씩(13-64). 사용자 이메일 · 직무는 directory 가 공개 범위로 거른 값(13-36)
    listSoftwareAccountPage(ctx, id, { chip: one(q.plan), q: one(q.q), page: pageParam(one(q.page)) }),
    showContracts ? listContracts(ctx, { targetId: id }) : Promise.resolve([]),
    showAmount
      ? getTargetCosts(ctx, [id], monthOf(kstToday()))
      : Promise.resolve(new Map()),
    // 고를 사람과 직무별 재직자는 account 가 묶는다 — 할당은 account 한 곳이다(03-flows 10).
    canWrite ? getAssignChoices(ctx, id) : Promise.resolve(null),
    // 플랜별 갱신일 — 플랜 계약, 없으면 소프트웨어 계약(03-flows 13). 계산은 service 가 한다.
    showContracts ? listPlanRenewals(ctx, id) : Promise.resolve([]),
    // 좌석 사용자 이름 — 남의 계정을 모두 보는 사람은 계정 표로 본다. 그 밖은 `software.holder` 를 공개했을 때만
    // 이름이 온다(로그인 아이디 없이, 05-questions U4-2 (나)). 숨김이면 account 가 빈 목록을 준다.
    canReadAll ? Promise.resolve([]) : listSeatHolders(ctx, id),
    // 플랜 단가로 센 이번 달 비용 · 덮인 계약의 비교 · 섞인 계약 경고(03-flows 13, 13-122, 리뷰 R-38) — 금액이라 `cost.amount` 가 있을 때만
    showAmount ? getSoftwarePlanCosts(ctx, id, software.plans.map((p) => ({ id: p.id, name: p.name ?? null }))) : Promise.resolve(null),
  ]))
  // 처리 대기 상자 · 내 요청(03-flows 21). 관리 책임자 후보는 찾을 때 불러온다(검색형 사람 선택, 13-362 · 리뷰 R-280)
  const box = await getRequestBox(ctx, id)
  const cost = costs.get(id)

  const { counts, chip } = accountPage
  const range = pageRange(accountPage.total, SOFTWARE_ACCOUNT_PAGE_SIZE, accountPage.page)
  // 요약 줄(시안 v1.6 SoftwareDetail, step-U U-12j) — 이용자 / 좌석은 목록과 같은 셈(상한 있는 플랜의 합, `seatSum`)
  const seats = seatSum(software.plans)
  // 계약 n — 이 소프트웨어 전체를 덮는 계약과 한 플랜만 덮는 계약을 나눠 센다
  const planContracts = contracts.filter((c) => c.targets.some((t) => t.targetId === id && t.planName)).length
  // 비교 줄(13-432 ③) — 합한 계약 묶음은 목록에서 그 가운데 첫 계약 아래에만 한 번 그린다
  const compareOf = new Map<string, NonNullable<typeof planCost>['contracts'][number]>()
  for (const x of planCost?.contracts ?? []) {
    const first = contracts.find((c) => x.contractIds.includes(c.id))
    if (first) compareOf.set(first.id, x)
  }

  // 탭(03-decisions 13-34) — 계약 탭은 계약 · 비용 칸을 볼 수 있을 때만, 변경 이력 탭은 `change_log` 조회가 있을 때만
  const showCostTab = showAmount || showContracts
  const showHistory = canReadChangeLog(ctx)
  const tabs: LinkTab[] = [
    // 계정 n — 공용 계정을 포함한 전체(칩 "전체" 와 같은 수)
    { key: 'accounts', label: canReadAll ? ko.tabAccounts : ko.myAccountTitle, count: counts.all },
    ...(showCostTab ? [{ key: 'contracts', label: ko.tabContracts, ...(showContracts ? { count: contracts.length } : {}) }] : []),
    ...(showHistory ? [{ key: 'history', label: ko.tabHistory }] : []),
  ]
  const want = one(q.tab)
  const tab = (tabs.some((t) => t.key === want) ? want : FIRST_TAB) as TabKey

  // 머리 아래에 여는 칸 — 더 보기(⋯)의 "소프트웨어 수정" · "삭제"(13-35). 권한이 없으면 주소에 있어도 열지 않는다
  const opening = q.edit === '1' && canEditSoftware ? 'edit' : q.do === 'delete' && canDelete ? 'delete' : null
  // ⋯ "보안 검토 기록"(03-flows 35 · 리뷰 R-239) — 할당과 같은 사람(`software` 수정 또는 관리 책임자)
  const reviewing = q.do === 'review' && canWrite
  // 내년 예상 인상률(리뷰 R-101 · R-125) — 요약 줄 칸과 수정 칸이 같은 값을 쓴다. 금액이 보이지 않으면 null(관리 책임자는 맡은
  // 소프트웨어의 공개 범위로, 13-221 — 판정은 service 가 `managerId` 로 한다). 값 글: 관리자 값 "n%", 없으면 "자동 — 근거 이름 n%", 그것도 없으면 "—"
  const raise = await findSoftwareRaiseSummary(ctx, id)
  // 요약 줄 "월간 비용" · "가장 이른 갱신" — 인상률과 같은 판정 하나(13-227, 리뷰 R-128). 금액이 보이지 않으면 null 이라 두 칸이 빠진다
  const summaryCost = await findSoftwareSummaryCost(ctx, id)
  // 월간 비용 막대(리뷰 R-155) — 플랜 단가로 센 플랜별 금액, 나머지(계약으로 센 몫)는 회색 "계약". 둘 이상으로 나뉠 때만 그린다 —
  // 한 덩어리 막대는 큰 숫자와 같은 말이다(기본 플랜 하나 · 계약만 있는 소프트웨어는 숫자만)
  const monthParts = (() => {
    if (!summaryCost?.monthlyKrw || !planCost) return null
    const total = BigInt(summaryCost.monthlyKrw)
    const byPlan = topShares(software.plans.map((p) => ({ name: p.name ?? '—', krw: BigInt(planCost.plans[p.id]?.krw ?? '0') })))
    const planSum = byPlan.top.reduce((s, x) => s + x.krw, 0n) + byPlan.rest.krw
    const parts: { name: string; v: bigint; gray?: boolean }[] = [
      ...byPlan.top.map((x) => ({ name: x.name, v: x.krw })),
      ...(byPlan.rest.count > 0 ? [{ name: ko.infoRest(byPlan.rest.count), v: byPlan.rest.krw, gray: true }] : []),
      ...(total > planSum ? [{ name: ko.sdByContract, v: total - planSum, gray: true }] : []),
    ]
    return byPlan.top.length > 0 && parts.length >= 2 ? parts : null
  })()
  // 직무별 계정 막대(리뷰 R-155) — 계정을 관리할 수 있는 사람의 화면에만 오는 직무 목록 · 고를 계정(pool)으로 센다. 직무로 센 계정이 없으면 그리지 않는다
  const jobs = (() => {
    if (!canWrite || !choices) return null
    const j = jobShares(accountPage.pool, choices.jobRoles)
    if (j.roles.length === 0) return null
    const top = j.roles.slice(0, 6)
    const rest = j.roles.slice(6)
    const parts: { name: string; v: number; gray?: boolean }[] = [
      ...top.map((r) => ({ name: r.name, v: r.n })),
      ...(rest.length > 0 ? [{ name: ko.infoRest(rest.length), v: rest.reduce((s, r) => s + r.n, 0), gray: true }] : []),
      ...(j.outside > 0 ? [{ name: ko.sdNoJob, v: j.outside, gray: true }] : []),
    ]
    return { parts, outside: j.outside, total: accountPage.pool.length }
  })()
  // 가장 이른 갱신의 계약 기간 진행 막대 — 그 갱신일을 가진 계약(해지되지 않은 것)의 시작일부터. 계약 목록이 보일 때만
  const renewContract = summaryCost?.renewOn
    ? contracts.find((c) => !c.terminatedAt && (c.renewDate ?? c.endDate) === summaryCost.renewOn)
    : undefined
  const termPct = renewContract && summaryCost?.renewOn ? termProgress(renewContract.startDate, summaryCost.renewOn, kstToday()) : null
  const term = renewContract && termPct !== null ? { start: renewContract.startDate, pct: termPct } : null
  const raiseAutoText = raise ? ko.raiseAuto(ko.finx.forecast.source[raise.auto.source]!, `${raise.auto.pct}%`) : ''
  const raiseText = !raise ? '' : raise.admin !== null ? `${raise.admin}%` : raise.auto.source !== 'NONE' ? raiseAutoText : '—'
  const more = [
    ...(canEditSoftware ? [{ label: ko.editSoftware, href: `${base}?edit=1` }] : []),
    ...(canWrite ? [{ label: SOFTWARE_REVIEW_WORDS.record, href: `${base}?do=review` }] : []),
    ...(canDelete ? [{ label: ko.deleteSoftware, href: `${base}?do=delete`, danger: true }] : []),
  ]

  // ── 계정 탭(13-54 · 13-64) — 주소 질의가 칩 · 검색 · 쪽과 오른쪽 영역을 든다 ──
  /** 지금 고른 것을 그대로 들고 일부만 바꾼 주소. 값이 비면 그 질의를 뺀다 */
  const hrefOf = (patch: Record<string, string | undefined>) => {
    const now: Record<string, string | undefined> = {
      plan: chip !== CHIP_ALL ? chip : undefined,
      q: accountPage.q || undefined,
      page: accountPage.page > 1 ? String(accountPage.page) : undefined,
    }
    const qs = new URLSearchParams()
    for (const [k, v] of Object.entries({ ...now, ...patch })) if (v) qs.set(k, v)
    const text = qs.toString()
    return text ? `${base}?${text}` : base
  }
  /** 칩을 바꾸면 첫 쪽부터 — 검색어는 그대로 든다 */
  const chipHref = (c: string) => hrefOf({ plan: c !== CHIP_ALL ? c : undefined, page: undefined })
  // 오른쪽 영역에 여는 칸 — 권한이 없거나 없는 플랜이면 주소에 있어도 열지 않는다
  const doWhat = one(q.do)
  const target = software.plans.find((p) => p.id === one(q.pid))
  const panel =
    doWhat === 'assign' && canWrite && choices ? 'assign'
    : doWhat === 'plan' && canEditSoftware ? 'plan-add'
    : doWhat === 'plan-edit' && canEditSoftware && target ? 'plan-edit'
    : doWhat === 'plan-delete' && canDelete && target ? 'plan-delete'
    : null
  const closePanel = hrefOf({})
  // 플랜 수정 칸의 "연동 라이선스"(13-349 ④) — 열었을 때만 읽는다
  const seatSku = panel === 'plan-edit' && target ? await listSeatSkuChoices(ctx, target.id) : null
  // 기본 플랜만 있으면 소프트웨어 수정 창에 같은 칸(13-351 ①), 요약 줄 할당 수 옆 "자동" 태그(②)
  const defaultOnly = software.plans.length === 1 && software.plans[0]!.isDefault ? software.plans[0]! : null
  const [editSeat, seatAuto] = await Promise.all([
    opening === 'edit' && defaultOnly ? listSeatSkuChoices(ctx, defaultOnly.id).then((c) => softwareSeatSkuOf(c, software.plans)) : null,
    findSoftwareSeatAuto(ctx, id),
  ])
  // 플랜 단가는 `software.planPrice` 다 — 보이는지는 account 가 판정해 준다(05-questions U4-4). 숨김이면 단가 칸째 빠진다
  const showPrice = software.can.seePlanPrice
  /** 요약 표 줄 끝 ⋯ — 플랜 수정 · 삭제(13-64), `cost` 수정이 있으면 플랜까지 채운 계약 추가(13-34 의 묶음 머리에서 옮김) */
  const moreOf = (p: PlanDto): MoreItem[] => [
    ...(canEditSoftware ? [{ label: ko.planEdit, href: hrefOf({ do: 'plan-edit', pid: p.id }) }] : []),
    ...(showContracts && canAddContract ? [{ label: ko.addPlanContract, href: contractNewHref(locale, { software: id, plan: p.id }) }] : []),
    ...(canDelete ? [{ label: ko.planDelete, href: hrefOf({ do: 'plan-delete', pid: p.id }), danger: true }] : []),
  ]
  // 기본 플랜 하나뿐인 소프트웨어(플랜을 따로 두지 않음) — 화면에는 플랜 이름 · 요약 표를 숨긴다(03-decisions 13-74 · 13-123, 리뷰 R-38).
  // 좌석은 요약 줄, 월 환산은 요약 줄, 상한 · 단가 · 단가 기준은 소프트웨어 수정 칸에 있다. 다른 플랜을 더하면 그때부터 보인다
  const onlyDefault = software.plans.length > 0 && software.plans.every((p) => p.isDefault)
  const chips: { key: string; label: string; n: number }[] = [
    { key: CHIP_ALL, label: ko.chipAll, n: counts.all },
    ...(onlyDefault ? [] : software.plans.map((p) => ({ key: p.id, label: p.name ?? '—', n: counts.byPlan[p.id] ?? 0 }))),
    ...(counts.noPlan > 0 ? [{ key: CHIP_NO_PLAN, label: ko.chipNoPlan, n: counts.noPlan }] : []),
    ...(counts.shared > 0 ? [{ key: CHIP_SHARED, label: ko.chipShared, n: counts.shared }] : []),
  ]

  return (
    <section className="software-detail">
      <p className="contract__crumb">
        <Link href={softwareListHref(locale)}>{ko.softwareTitle}</Link>
      </p>
      <PageHead
        title={
          <>
            {/* 머리 글자 상자(시안) — 이름의 앞 두 글자. 읽는 사람에게는 이름이 이미 있다 */}
            <span className="software-detail__mark" aria-hidden="true">{softwareMark(software.name)}</span>
            {software.name}
            <span className="tag tag--quiet">{ko.softwareType[software.type]}</span>
          </>
        }
        desc={software.vendor ?? undefined}
        // 주 버튼은 "계약 등록" 하나 — "계약 수정" 은 두지 않는다(계약이 여럿일 수 있어 계약 탭에서 계약마다, 03-decisions 13-35)
        primary={showContracts && canAddContract
          ? <Link className="btn btn--primary" href={contractNewHref(locale, { software: id })}>{ko.addContract}</Link>
          : undefined}
        // 소프트웨어 수정 · 삭제는 더 보기(⋯) — 누르면 주소가 바뀌고 머리 아래에 그 칸이 열린다
        more={more}
      >
        {/* 관리 책임자 줄 끝에 보안 검토 한 조각(13-285 ①, 기준 그림 saas-review-1218) */}
        <div className="sw-head-line">
          <ManagerHead software={software} pickSource={software.can.assignManager ? PICK_MANAGER : null} locale={locale} />
          <SoftwareReviewMark softwareId={software.id} review={software.review ?? null} />
        </div>
      </PageHead>

      {/* 메모는 머리 아래 한 줄 — 탭과 관계없이 보인다(03-decisions 13-54) */}
      {software.note && <p className="software-detail__note">{software.note}</p>}

      {opening && (
        <SoftwareEdit
          software={software} mode={opening} closeHref={base} listHref={softwareListHref(locale)} seatSku={editSeat?.choices ?? null}
          // 내년 예상 인상률 칸(screens "다른 화면에 더하는 칸", 리뷰 R-101) — 금액을 보고(`cost.amount`) 그 값을 쓸 수 있을 때(`cost` 조회)만
          raise={opening === 'edit' && raise && showContracts ? { admin: raise.admin, autoText: raiseAutoText } : undefined}
        />
      )}

      {reviewing && <SoftwareReviewForm softwareId={software.id} today={kstToday()} closeHref={base} />}

      {/* 받는 사람에게만 — 대기 칸이 자기 사람일 때(03-decisions 8-3) */}
      <ManagerTransferBox software={software} />

      {/* 요약 카드 — 이용자 / 시트 · 월간 비용 · 가장 이른 갱신 · 계약 n · 내년 예상 인상률(인포그래픽형, 리뷰 R-155 · 13-234, 시안 SoftwareDetailInfo).
          값과 보는 판정은 예전 요약 줄 그대로다(13-193 ⑥ "상세 머리는 지금 그대로"): 좌석은 `software.seats`, 계약은 `cost` 조회 — 숨긴 칸은 카드째 빠진다.
          월간 비용 · 갱신 · 인상률(13-225)은 같은 판정 하나 — 금액이 보이는 사람(관리 책임자는 맡은 소프트웨어의 공개 범위, 13-227).
          그래프는 같은 값을 글자로도 준다(`aria-label`) — 범례 · 진행 막대의 글은 따로 읽힌다 */}
      {(seats.kind === 'limited' || seats.kind === 'unlimited' || summaryCost || showContracts || raise) && (
        <dl className="software-detail__summary">
          {(seats.kind === 'limited' || seats.kind === 'unlimited') && (
            <div>
              <dt>{ko.colUsersSeats}</dt>
              <dd className="num sd-kpi__big">
                {/* 이용 좌석 → 이 소프트웨어로 거른 계정 관리(step-U 연결 이동 표). 넘겼으면 붉은 글자(README 공통 판단 6) */}
                <Link className={seats.kind === 'limited' && seats.over > 0 ? 'is-bad' : undefined} href={accountListHref(locale, { softwareId: software.id, view: 'all' })}>
                  {seats.kind === 'limited' ? `${seats.used} / ${seats.total}` : `${seats.members} / ${ko.seatUnlimited}`}
                </Link>
                <SoftwareSeatAuto auto={seatAuto} />
              </dd>
              {seats.kind === 'limited' ? (
                <>
                  <dd className="sd-kpi__chart"><SeatGauge used={seats.used} total={seats.total} label={ko.infoSeatsBar(seats.used, seats.total, seats.over)} /></dd>
                  {/* "적게 적는다"(13-193 ⑦) — 넘겼거나 남을 때만 */}
                  {seats.over > 0 ? <dd className="sd-kpi__sub is-bad">{ko.cardOver(seats.over)}</dd>
                    : seats.free > 0 ? <dd className="sd-kpi__sub">{ko.cardIdle(seats.free)}</dd> : null}
                </>
              ) : <dd className="sd-kpi__sub">{ko.cardNoCap}</dd>}
            </div>
          )}
          {summaryCost && (
            <div>
              <dt>{ko.colMonthly}</dt>
              <dd className="num sd-kpi__big">{summaryCost.monthlyKrw !== null ? won(summaryCost.monthlyKrw) : '—'}</dd>
              {monthParts && <dd className="sd-kpi__chart"><ShareBar parts={monthParts} label={ko.infoMonthBar} unit={(v) => won(BigInt(v))} /></dd>}
              {summaryCost.monthlyKrw !== null && BigInt(summaryCost.monthlyKrw) === 0n && <dd className="sd-kpi__sub">{ko.infoMonthEmpty}</dd>}
              {!onlyDefault && software.plans.length > 1 && <dd className="sd-kpi__sub">{ko.sdPlanCount(software.plans.length)}</dd>}
            </div>
          )}
          {summaryCost && (
            <div>
              <dt>{ko.earliestRenew}</dt>
              <dd className="num sd-kpi__big">{summaryCost.renewOn ? showDate(summaryCost.renewOn) : '—'}</dd>
              {term && (
                <>
                  <dd className="sd-kpi__chart">
                    <span className="sd-term" role="img" aria-label={ko.sdTermBar(showDate(term.start), showDate(summaryCost.renewOn!), term.pct)}>
                      <span style={{ width: `${term.pct}%` }} />
                    </span>
                  </dd>
                  <dd className="sd-kpi__sub" aria-hidden="true">{ko.sdTerm(showDate(term.start), term.pct)}</dd>
                </>
              )}
              {summaryCost.renewOn && summaryCost.renewDays !== null && (
                <dd className="sd-kpi__sub">
                  <span className={`dday ${dayClass(summaryCost.renewDays)}`}>{daysLeftText(ko.dayEvent.renew, summaryCost.renewDays)}</span>
                </dd>
              )}
            </div>
          )}
          {showContracts && (
            <div>
              <dt>{ko.contractTitle}</dt>
              <dd className="sd-kpi__big">
                <span className="num">{contracts.length}</span>
                <span className="sw-figures__unit"> {ko.infoRenewUnit}</span>
              </dd>
              <dd className="sd-kpi__sub">{ko.contractSplit(contracts.length - planContracts, planContracts).trim()}</dd>
            </div>
          )}
          {raise && (
            <div>
              <dt>{ko.raiseTitle}</dt>
              {/* "입력" 버튼은 입력할 수 있는 관리 책임자에게만(자동 값이 없을 때). 비용 수정 권한자는 "소프트웨어 수정" 칸에서 입력한다 */}
              <dd>
                <RaiseSummary softwareId={id} version={software.version} text={raiseText} admin={raise.admin} canInput={raise.summaryInput} />
              </dd>
            </div>
          )}
        </dl>
      )}
      {/* 본문 맨 위 — 처리 대기 상자, 또는 사용 · 반납 요청과 내 요청(screens.md "소프트웨어 상세") */}
      <RequestBox
        softwareId={id} box={box}
        plans={software.plans.flatMap((p) => (p.name ? [{ id: p.id, name: p.name, used: p.used, seatTotal: p.seatTotal, isDefault: p.isDefault }] : []))}
        // 요청을 받아들여 시트 상한을 넘기게 되면 시트 상한 줄을 세우고 할당 단추를 끈다(13-223). [시트 추가] 는 플랜을 고칠 수 있는 사람에게만
        canEditPlan={canEditSoftware}
      />

      <LinkTabs tabs={tabs} current={tab} href={base} label={ko.softwareTabs} />

      {/* 계정 — 단추 줄 → 플랜 요약 표 → 계정 목록 하나(13-54 · 13-64). 단추가 여는 칸은 오른쪽 영역(소프트웨어 목록의 우측 할당 영역과 같은 꼴) */}
      {tab === 'accounts' && (
        <div className={panel ? 'split-pane software-detail__accounts' : 'software-detail__accounts'}>
          <section className="split-pane__main" aria-labelledby="sw-accounts-title">
            <h2 id="sw-accounts-title" className="sr-only">{canReadAll ? ko.accountTitle : ko.myAccountTitle}</h2>
            {(canWrite && choices || canEditSoftware) && (
              <div className="software-detail__tools">
                {canWrite && choices && (
                  <Link
                    id="sw-do-assign" className={`btn btn--primary${panel === 'assign' ? ' is-on' : ''}`} scroll={false}
                    href={hrefOf({ do: panel === 'assign' ? undefined : 'assign' })} aria-expanded={panel === 'assign'} aria-controls="sw-side"
                  >
                    {ko.btnAssign}
                  </Link>
                )}
                {canEditSoftware && (
                  <Link
                    id="sw-do-plan" className={`btn${panel === 'plan-add' ? ' is-on' : ''}`} scroll={false}
                    href={hrefOf({ do: panel === 'plan-add' ? undefined : 'plan' })} aria-expanded={panel === 'plan-add'} aria-controls="sw-side"
                  >
                    {ko.btnAddPlan}
                  </Link>
                )}
              </div>
            )}

            {!onlyDefault && <PlanSummary
              plans={software.plans}
              renewals={showContracts ? planRenewals : null}
              earliestRenewOn={summaryCost?.renewOn ?? null}
              showPrice={showPrice}
              counts={counts}
              chip={chip}
              chipHref={chipHref}
              moreOf={moreOf}
              costs={planCost ? planCost.plans : null}
              unpricedCovered={planCost?.unpricedCovered ?? []}
            />}

            {/* 직무별 계정 수(인포그래픽형, 리뷰 R-155 · 시안 "계정 n개 · 직무별") — 계정을 관리할 수 있는 사람에게만(직무 목록 · 고를 계정이 그때만 온다).
                아래 표와 같은 칩 · 검색으로 거른 계정을 센다. 직무로 고를 수 없는 계정은 회색 "직무 없음"으로 끝에(README 화면별 판단) */}
            {jobs && (
              <section className="sd-jobs" aria-labelledby="sd-jobs-title">
                <div className="sd-jobs__head">
                  <h3 id="sd-jobs-title" className="sd-jobs__title">{ko.sdJobTitle(jobs.total)}</h3>
                  {jobs.outside > 0 && <p className="sd-jobs__note">{ko.sdJobOutside(jobs.outside)}</p>}
                </div>
                <ShareBar parts={jobs.parts} label={ko.sdJobBar} />
              </section>
            )}

            {/* USER 에게는 자기 계정만 온다. 숫자에 이름을 붙이지 않으면 목록의 전사 숫자와 달라 보여 틀린 것처럼 읽힌다 — 07-permissions */}
            {!canReadAll && software.accountCount !== undefined && (
              <p className="form-help"><span className="tag tag--quiet">{ko.allAccounts(software.accountCount)}</span></p>
            )}

            {/*
              플랜 칩 · 검색 — 남의 계정을 모두 보는 사람에게만(자기 계정만 보는 사람은 거를 것이 없다). 칩은 링크다.
              검색은 자산 목록 · 소프트웨어 목록과 같은 필터 줄 — "검색" 단추 없이 Enter 로 거른다(S-1, 리뷰 R-65 타). 고른 칩은 숨은 칸으로 든다
            */}
            {canReadAll && (
              <FilterBar
                label={ko.accountSearch}
                buttons={(
                  // 필터 버튼과 같은 모양(04-ui "필터 버튼") — 한 번에 하나만 켜지는 링크다
                  // 플랜 이름(상한 60자)이 칩 줄 폭을 넘으면 이름만 말줄임하고 건수는 남긴다(리뷰 R-105 가). 전체 이름은 바로 위 플랜 요약 표에
                  // 있고, 칩의 접근 이름 · 찾기 · 복사는 전체 이름 그대로다. title 은 마우스로 볼 때 덧붙인 길일 뿐이다
                  <ul className="status-filter status-filter--plans" aria-label={ko.chipsLabel}>
                    {chips.map((c) => (
                      <li key={c.key}>
                        <Link
                          className={c.key === chip ? 'status-btn status-btn--on' : 'status-btn'} scroll={false}
                          href={chipHref(c.key)} aria-current={c.key === chip ? 'true' : undefined} title={c.label}
                        >
                          <span className="status-btn__label">{c.label}</span> <span className="status-btn__count num">{c.n}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
                keep={{ plan: chip !== CHIP_ALL ? chip : undefined }}
                search={(
                  <div>
                    <label htmlFor="sw-account-q">{ko.search}</label>
                    <input id="sw-account-q" type="search" name="q" defaultValue={accountPage.q} placeholder={ko.accountSearch} maxLength={100} />
                  </div>
                )}
              />
            )}

            {/* 계정 표는 account 의 것 하나다 — 계정 관리와 같은 표에 해제 · 여러 명 해제가 있다(04-usage-feedback 18 · 20).
                여기서는 플랜을 열로 보이고 소프트웨어 열을 끈다 — 이 화면이 그 소프트웨어다(19) */}
            {/* 빈 목록 안내도 표 조각 안에서 그린다 — 모두 해제한 뒤에도 완료 안내가 같은 자리에 남는다(13-411) */}
            <AccountRows
                // 칩 · 검색이 바뀌면 다른 목록이다 — 고른 줄을 비운다. 쪽을 넘기는 것은 같은 목록이라 고른 줄이 남는다(13-82)
                key={`${chip}|${accountPage.q}`}
                rows={accountPage.rows}
                plans={software.plans.map((p) => ({ id: p.id, softwareId: id, name: p.name ?? '—' }))}
                canWrite={canWrite}
                showPerson={canReadAll}
                showSoftware={false}
                showPlan={!onlyDefault}
                // 이 화면은 한 소프트웨어다 — 직무로 고르면 그 직무 재직자의 이 소프트웨어 계정만 골라진다(17)
                jobRoles={choices?.jobRoles}
                // 쪽과 관계없이 고르고 풀 수 있게 — 계정을 관리할 수 있는 사람의 화면에만 보낸다
                pool={canWrite ? accountPage.pool : undefined}
                empty={accountPage.rows.length === 0 ? <p className="empty">{counts.all === 0 ? ko.swAccountEmpty : ko.accountListEmpty}</p> : null}
              />
            {canReadAll && accountPage.total > 0 && (
              <Pager path={base} range={range} total={accountPage.total} keep={{ plan: chip !== CHIP_ALL ? chip : undefined, q: accountPage.q || undefined }} />
            )}

            {/* 좌석 사용자 — 남의 계정을 모두 볼 수 없는 사람에게 `software.holder` 를 공개했을 때(개요 탭에서 옮김, 13-54) */}
            {holders.length > 0 && (
              <section className="costs__block">
                <h3 className="software-detail__sub">
                  {ko.seatHoldersTitle}
                  <span className="count">{holders.length}</span>
                </h3>
                {/* 이름만 — 로그인 아이디 · 관리자 여부는 오지 않는다 */}
                <ul className="costs__rank">
                  {holders.map((h, i) => (
                    <li key={`${h.planId ?? '-'}:${i}`}>
                      <span>
                        <Link href={personHref(locale, h.personId)}>{h.personName}</Link>
                        {/* 같은 이름일 때만 "조직 · 직책"(리뷰 R-57) — 서버가 판정해 실었다 */}
                        {h.personSub && <PersonSub {...h.personSub} locale={locale} />}
                      </span>
                      {h.planName && <span className="tag tag--quiet software-detail__plan-tag">{h.planName}</span>}
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </section>

          {/* 오른쪽 영역 — 열리면 초점이 제목으로, 닫히면 연 단추로 돌아간다(`side-panel.tsx`) */}
          {panel && (
            <SidePanel
              kind={target ? `${panel}:${target.id}` : panel}
              label={ko.sidePanelLabel}
              title={panel === 'assign' ? ko.assignPanelTitle(software.name)
                : panel === 'plan-add' ? ko.btnAddPlan
                : panel === 'plan-edit' ? ko.planEdit : ko.planDelete}
              closeHref={closePanel}
              closeLabel={ko.sidePanelClose}
              returnTo={panel === 'assign' ? '#sw-do-assign' : target && panel !== 'plan-add' ? `#${planMoreId(target.id)}` : '#sw-do-plan'}
              fallback={canEditSoftware ? '#sw-do-plan' : '#sw-do-assign'}
            >
              {panel === 'assign' && choices ? (
                <AssignBlock
                  softwareId={id}
                  // 좌석 수는 보일 때만 온다 — 넘게 되면 할당 묶음이 시트 상한 줄을 세우고 단추를 끈다(13-223)
                  plans={software.plans.map((p) => ({ id: p.id, name: p.name ?? '—', used: p.used, seatTotal: p.seatTotal, isDefault: p.isDefault }))}
                  choices={choices}
                  closeHref={closePanel}
                />
              ) : panel === 'plan-add' ? (
                <PlanForm
                  key="add" softwareId={id} mode="add" showPrice={showPrice} closeHref={closePanel}
                  // 기본 플랜만 있을 때 처음 더하는 플랜 — 기본 플랜 칩의 계정 수만큼 옮길지 묻는다(03-decisions 13-123, 리뷰 R-38)
                  defaultAccounts={software.plans.every((p) => p.isDefault) ? software.plans.reduce((n, p) => n + (counts.byPlan[p.id] ?? 0), 0) : 0}
                />
              ) : (panel === 'plan-edit' || panel === 'plan-delete') && target ? (
                <PlanForm key={`${panel}:${target.id}`} softwareId={id} plan={target} mode={panel === 'plan-edit' ? 'edit' : 'delete'} showPrice={showPrice} closeHref={closePanel} seatSku={seatSku} />
              ) : null}
            </SidePanel>
          )}
        </div>
      )}

      {/* 계약 — 일회성 · 계약 목록 · "계약 등록"(13-34, 리뷰 65). 월 환산 · 가장 이른 갱신은 탭 위 요약 줄에만 — 같은 숫자를
          두 번 보이지 않는다. 플랜별 갱신일은 계정 탭 플랜 요약 표의 계약 칸에 있다(13-64) */}
      {tab === 'contracts' && showCostTab && (
        <section className="costs__block">
          <h2>
            {showContracts ? ko.contractTitle : ko.costTitle}
            {showContracts && <span className="count">{contracts.length}</span>}
            {/* 계약 등록 화면을 대상이 채워진 채 연다 — 등록 화면을 새로 만들지 않는다(screens.md, 04-usage-feedback 12) */}
            {showContracts && canAddContract && (
              <Link className="btn" href={contractNewHref(locale, { software: id })}>{ko.addContract}</Link>
            )}
          </h2>
          {showAmount && cost && BigInt(cost.onetimeKrw) > 0n && (
            <div className="contract__sums">
              <div>
                <span>{ko.onetimeLabel}</span>
                <b className="num">{won(cost.onetimeKrw)}</b>
              </div>
            </div>
          )}
          {/* 단가 플랜과 단가 없는 플랜이 한 계약에 섞이면 단가 없는 플랜의 비용이 빠진다(13-122) — 플랜 요약 표와 같은 경고 */}
          {planCost && planCost.unpricedCovered.length > 0 && (
            <p className="field-warn" role="note">{ko.planMixedWarn(planCost.unpricedCovered.join(' · '))}</p>
          )}
          {!showContracts ? null : contracts.length === 0 ? (
            <p className="empty">{ko.contractEmpty}</p>
          ) : (
            <ul className="costs__rank">
              {contracts.map((c) => (
                <li key={c.id}>
                  <Link href={contractHref(locale, c.id)}>{c.name}</Link>
                  {/* 이 소프트웨어의 한 플랜만 덮는 계약이면 어느 플랜인지 적는다 */}
                  {/* 끊을 곳 없는 긴 플랜 이름은 꼬리표 안에서 줄을 바꾼다(리뷰 R-105 나 — R-103 가와 같은 길) */}
                  {c.targets.filter((t) => t.targetId === id && t.planName).map((t) => (
                    <span key={t.planId} className="tag tag--quiet software-detail__plan-tag">{t.planName}</span>
                  ))}
                  <span className="costs__rank-tag">
                    {c.cycle === 'ONETIME' && (
                      <span className="tag tag--onetime">{ko.contractCycle.ONETIME}</span>
                    )}
                    {c.terminatedAt && <span className="tag tag--warn">{ko.terminated}</span>}
                  </span>
                  <span className="nowrap software-detail__period">
                    {showDate(c.startDate)} ~ {showDate(c.endDate)}
                  </span>
                  <b className="num">
                    {amount(c.amount, c.currency)}
                  </b>
                  {/* 단가 플랜에 덮인 계약 — 비용에 넣지 않고 비교에만(13-122). "계약 ₩a · 단가로 센 값 ₩b · 차이 ₩c" */}
                  {compareOf.get(c.id) && (() => {
                    const x = compareOf.get(c.id)!
                    return (
                      <small className="software-detail__compare" title={x.names.length > 1 ? x.names.join(' · ') : undefined}>
                        {ko.planCompare(won(x.contractKrw), won(x.planKrw), won(x.diffKrw), x.contractIds.length)}
                      </small>
                    )
                  })()}
                </li>
              ))}
            </ul>
          )}
        </section>
      )}

      {/* 변경 이력 — 표를 두지 않고 변경 이력 화면으로(13-34). 그 소프트웨어 줄의 기록만(대상 하나만 거르기 `software`) */}
      {tab === 'history' && showHistory && (
        <section className="costs__block software-detail__history">
          <p>{ko.historyHelp}</p>
          <p>
            <Link className="btn" href={`/${locale}/settings/changes?entity=software&id=${id}`}>{ko.historyLink}</Link>
          </p>
        </section>
      )}
    </section>
  )
}

