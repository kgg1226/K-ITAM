import type { ReactNode } from 'react'
import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import {
  canDeleteSoftware, canManageAccount, canManageCost, canReadAllAccounts, canReadChangeLog, canSeeCost, canSeeField,
} from '@/core/domain/auth/policy'
import { LinkTabs, type LinkTab } from '@/core/ui/tabs'
import { dayClass, dayText, kstToday } from '@/core/domain/day'
import { orNotFound, uuidOr404 } from '@/core/http/page-guard'
import { showDate } from '@/core/ui/date'
import { PageHead } from '@/core/ui/page-head'
import {
  getAssignChoices, getRequestBox, getSoftware, listAccounts, listManagerCandidates, listSeatHolders,
} from '@/modules/account/reads'
import { AccountRows, AssignBlock, ManagerHead, ManagerTransferBox, PlanBlock, RequestBox, SoftwareEdit } from '@/modules/account/ui'
import { getTargetCosts, listContracts, listPlanRenewals } from '../service'
import { monthOf } from '../rules'
import { ko } from '../locales/ko'
import { amount, won } from '@/core/domain/money-view'
import { fields } from '../visibility'
import { seatSum } from '@/core/domain/seat'
import { accountListHref, contractHref, contractNewHref, personHref, softwareHref, softwareListHref } from '@/core/ui/links'

/** 탭 넷(03-decisions 13-34) — 처음 열면 계정 탭 */
type TabKey = 'overview' | 'accounts' | 'contracts' | 'history'
const FIRST_TAB: TabKey = 'accounts'

export default async function SoftwareDetailPage(props: {
  params: Promise<{ locale: string; id: string }>
  searchParams: Promise<{ tab?: string | string[]; edit?: string | string[]; do?: string | string[] }>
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
  const [accounts, contracts, costs, choices, planRenewals, holders] = await orNotFound(Promise.all([
    // 계정 표의 사용자 이메일 · 직무는 directory 가 공개 범위로 거른 값(03-decisions 13-36)
    listAccounts(ctx, { softwareId: id }, { withPerson: true }),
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
  ]))
  // 처리 대기 상자 · 내 요청(03-flows 21)과 관리 책임자로 고를 사람(최고 관리자만)
  const [box, candidates] = await Promise.all([
    getRequestBox(ctx, id),
    software.can.assignManager ? listManagerCandidates(ctx) : Promise.resolve(null),
  ])
  const cost = costs.get(id)

  const shared = accounts.filter((a) => a.isShared)
  const personal = accounts.filter((a) => !a.isShared)
  // 요약 줄(시안 v1.6 SoftwareDetail, step-U U-12j) — 이용자 / 좌석은 목록과 같은 셈(상한 있는 플랜의 합, `seatSum`)
  const seats = seatSum(software.plans)
  // 계약 n — 이 소프트웨어 전체를 덮는 계약과 한 플랜만 덮는 계약을 나눠 센다
  const planContracts = contracts.filter((c) => c.targets.some((t) => t.targetId === id && t.planName)).length

  // 탭(03-decisions 13-34) — 계약 탭은 계약 · 비용 칸을 볼 수 있을 때만, 변경 이력 탭은 `change_log` 조회가 있을 때만
  const showCostTab = showAmount || showContracts
  const showHistory = canReadChangeLog(ctx)
  const tabs: LinkTab[] = [
    { key: 'overview', label: ko.tabOverview },
    { key: 'accounts', label: canReadAll ? ko.tabAccounts : ko.myAccountTitle, count: personal.length },
    ...(showCostTab ? [{ key: 'contracts', label: ko.tabContracts, ...(showContracts ? { count: contracts.length } : {}) }] : []),
    ...(showHistory ? [{ key: 'history', label: ko.tabHistory }] : []),
  ]
  const want = typeof q.tab === 'string' ? q.tab : undefined
  const tab = (tabs.some((t) => t.key === want) ? want : FIRST_TAB) as TabKey

  // 머리 아래에 여는 칸 — 더 보기(⋯)의 "소프트웨어 수정" · "삭제"(13-35). 권한이 없으면 주소에 있어도 열지 않는다
  const opening = q.edit === '1' && canEditSoftware ? 'edit' : q.do === 'delete' && canDelete ? 'delete' : null
  const more = [
    ...(canEditSoftware ? [{ label: ko.editSoftware, href: `${base}?edit=1` }] : []),
    ...(canDelete ? [{ label: ko.deleteSoftware, href: `${base}?do=delete`, danger: true }] : []),
  ]

  // 계정 표의 플랜 묶음 머리 — "n / m석 · 갱신 {날짜} · [근거]"(13-34). 좌석은 `software.seats`, 갱신 · 근거는 `cost` 조회
  const renewOf = new Map(planRenewals.map((r) => [r.planId, r]))
  const planHeads: Record<string, ReactNode> = Object.fromEntries(
    software.plans.map((p) => [p.id, <PlanHead key={p.id} plan={p} renew={renewOf.get(p.id)} addHref={showContracts && canAddContract ? contractNewHref(locale, { software: id, plan: p.id }) : null} />]),
  )

  return (
    <section className="software-detail">
      <p className="contract__crumb">
        <Link href={softwareListHref(locale)}>{ko.softwareTitle}</Link>
      </p>
      <PageHead
        title={
          <>
            {/* 머리 글자 상자(시안) — 이름의 앞 두 글자. 읽는 사람에게는 이름이 이미 있다 */}
            <span className="software-detail__mark" aria-hidden="true">{markOf(software.name)}</span>
            {software.name}
            <span className="tag tag--quiet">{ko.softwareType[software.type]}</span>
          </>
        }
        desc={software.vendor ?? '—'}
        // 주 버튼은 "계약 추가" 하나 — "계약 수정" 은 두지 않는다(계약이 여럿일 수 있어 계약 탭에서 계약마다, 03-decisions 13-35)
        primary={showContracts && canAddContract
          ? <Link className="btn btn--primary" href={contractNewHref(locale, { software: id })}>{ko.addContractPrimary}</Link>
          : undefined}
        // 소프트웨어 수정 · 삭제는 더 보기(⋯) — 누르면 주소가 바뀌고 머리 아래에 그 칸이 열린다
        more={more}
      >
        <ManagerHead software={software} candidates={candidates} locale={locale} />
      </PageHead>

      {opening && <SoftwareEdit software={software} mode={opening} closeHref={base} listHref={softwareListHref(locale)} />}

      {/* 받는 사람에게만 — 대기 칸이 자기 사람일 때(03-decisions 8-3) */}
      <ManagerTransferBox software={software} />

      {/* 요약 줄 — 이용자 / 좌석 · 월 환산 · 가장 이른 갱신 · 계약 n(시안 v1.6, step-U U-12j). 보는 판정은 아래 칸들과 같다:
          좌석은 `software.seats`, 월 환산 · 갱신은 `cost.amount`, 계약은 `cost` 조회 — 숨긴 칸은 줄째 빠진다 */}
      {(seats.kind === 'limited' || seats.kind === 'unlimited' || showAmount || showContracts) && (
        <dl className="card software-detail__summary">
          {(seats.kind === 'limited' || seats.kind === 'unlimited') && (
            <div>
              <dt>{ko.colUsersSeats}</dt>
              <dd className="num">
                {/* 이용 좌석 → 이 소프트웨어로 거른 계정 관리(step-U 연결 이동 표) */}
                <Link href={accountListHref(locale, { softwareId: software.id, view: 'all' })}>
                  {seats.kind === 'limited' ? `${seats.used} / ${seats.total}` : `${seats.members} / ${ko.seatUnlimited}`}
                </Link>
              </dd>
            </div>
          )}
          {showAmount && (
            <div>
              <dt>{ko.colMonthly}</dt>
              <dd className="num">{cost ? won(cost.monthlyKrw) : '—'}</dd>
            </div>
          )}
          {showAmount && (
            <div>
              <dt>{ko.earliestRenew}</dt>
              <dd className="nowrap">
                {cost?.renewOn ? (
                  <>
                    <span className="num">{showDate(cost.renewOn)}</span>
                    {cost.renewDays !== null && (
                      <span className={`dday ${dayClass(cost.renewDays)}`}>
                        {cost.renewDays < 0 ? `${ko.overdue} ${-cost.renewDays}${ko.daysUnit}` : dayText(cost.renewDays)}
                      </span>
                    )}
                  </>
                ) : '—'}
              </dd>
            </div>
          )}
          {showContracts && (
            <div>
              <dt>{ko.contractTitle}</dt>
              <dd>
                <span className="num">{contracts.length}</span>
                <small className="software-detail__summary-sub">
                  {ko.contractSplit(contracts.length - planContracts, planContracts)}
                </small>
              </dd>
            </div>
          )}
        </dl>
      )}
      {/* 본문 맨 위 — 처리 대기 상자, 또는 사용 · 반납 요청과 내 요청(screens.md "소프트웨어 상세") */}
      <RequestBox
        softwareId={id} box={box}
        plans={software.plans.flatMap((p) => (p.name ? [{ id: p.id, name: p.name }] : []))}
      />

      <LinkTabs tabs={tabs} current={tab} href={base} label={ko.softwareTabs} />

      {/* 개요 — 메모 · 플랜 묶음 · 공용 계정 · 좌석 사용자(13-34) */}
      {tab === 'overview' && (
        <>
          {software.note && <p className="software-detail__note">{software.note}</p>}

          <PlanBlock
            softwareId={id}
            plans={software.plans}
            canWrite={canEditSoftware}
            canDelete={canDelete}
            // 플랜 단가는 `software.planPrice` 다 — 숨김이면 account 가 칸째 빼서 준다(05-questions U4-4)
            showPrice={software.plans.some((p) => p.unitPrice !== undefined)}
          />

          {shared.length > 0 && (
            <section className="costs__block">
              <h2>
                {ko.sharedTitle}
                <span className="count">{shared.length}</span>
              </h2>
              <ul className="shared">
                {shared.map((a) => (
                  <li key={a.id}>
                    <span className="shared__id">{a.loginId ?? '—'}</span>
                    <span className="shared__owner">
                      {ko.responsible} {a.sharedAccountResponsibleName ?? '—'}
                    </span>
                    <span className={`tag${a.status === 'ACTIVE' ? '' : ' tag--warn'}`}>
                      {ko.accountStatus[a.status]}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {holders.length > 0 && (
            <section className="costs__block">
              <h2>
                {ko.seatHoldersTitle}
                <span className="count">{holders.length}</span>
              </h2>
              {/* 이름만 — 로그인 아이디 · 관리자 여부는 오지 않는다 */}
              <ul className="costs__rank">
                {holders.map((h, i) => (
                  <li key={`${h.planId ?? '-'}:${i}`}>
                    <span><Link href={personHref(locale, h.personId)}>{h.personName}</Link></span>
                    {h.planName && <span className="tag tag--quiet">{h.planName}</span>}
                  </li>
                ))}
              </ul>
            </section>
          )}
        </>
      )}

      {/* 계정 — 할당 묶음 + 계정 표(플랜 묶음 머리에 좌석 · 갱신 · 근거, 13-34 · 13-36) */}
      {tab === 'accounts' && (
        <section className="costs__block" aria-labelledby="sw-accounts-title">
          <h2 id="sw-accounts-title" className="sr-only">{canReadAll ? ko.accountTitle : ko.myAccountTitle}</h2>
          {/* USER 에게는 자기 계정만 온다. 숫자에 이름을 붙이지 않으면 목록의 전사 숫자와 달라 보여 틀린 것처럼 읽힌다 — 07-permissions */}
          {!canReadAll && software.accountCount !== undefined && (
            <p className="form-help"><span className="tag tag--quiet">{ko.allAccounts(software.accountCount)}</span></p>
          )}
          {canWrite && choices && (
            <AssignBlock
              softwareId={id}
              plans={software.plans.map((p) => ({ id: p.id, name: p.name ?? '—' }))}
              choices={choices}
            />
          )}
          {/* 계정 표는 account 의 것 하나다 — 계정 관리와 같은 표에 해제·여러 명 해제가 있다(04-usage-feedback 18 · 20).
              여기서는 플랜별로 묶고 소프트웨어 열을 끈다 — 이 화면이 그 소프트웨어다(19). */}
          {personal.length === 0 && !software.plans.some((p) => planHeads[p.id]) ? (
            <p className="empty">{ko.swAccountEmpty}</p>
          ) : (
            <AccountRows
              rows={personal}
              plans={software.plans.map((p) => ({ id: p.id, softwareId: id, name: p.name ?? '—' }))}
              canWrite={canWrite}
              showPerson={canReadAll}
              showSoftware={false}
              groupByPlan
              planHeads={planHeads}
              // 이 화면은 한 소프트웨어다 — 직무로 고르면 그 직무 재직자의 이 소프트웨어 계정만 골라진다(17)
              jobRoles={choices?.jobRoles}
            />
          )}
        </section>
      )}

      {/* 계약 — 일회성 · 계약 목록 · "계약 추가"(13-34, 리뷰 65). 월 환산 · 가장 이른 갱신은 탭 위 요약 줄에만 — 같은 숫자를
          두 번 보이지 않는다. 플랜별 갱신일은 계정 탭의 묶음 머리로 옮겼다 */}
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
          {!showContracts ? null : contracts.length === 0 ? (
            <p className="empty">{ko.contractEmpty}</p>
          ) : (
            <ul className="costs__rank">
              {contracts.map((c) => (
                <li key={c.id}>
                  <Link href={contractHref(locale, c.id)}>{c.name}</Link>
                  {/* 이 소프트웨어의 한 플랜만 덮는 계약이면 어느 플랜인지 적는다 */}
                  {c.targets.filter((t) => t.targetId === id && t.planName).map((t) => (
                    <span key={t.planId} className="tag tag--quiet">{t.planName}</span>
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

/** 머리 글자 상자의 글자 — 이름 앞 두 글자(라틴 글자는 첫 글자 대문자 · 둘째 소문자, 한글은 첫 글자 하나) */
function markOf(name: string): string {
  const chars = Array.from(name.trim())
  if (chars.length === 0) return '—'
  if (!/[A-Za-z0-9]/.test(chars[0]!)) return chars[0]!
  return (chars[0]!.toUpperCase() + (chars[1] ?? '').toLowerCase()).trim()
}

/**
 * 계정 표의 플랜 묶음 머리 덧붙임(13-34, 시안 "Professional · 6 / 8석 · 갱신 2027-03-14 [이 플랜의 계약]").
 * 좌석은 `software.seats`(플랜에 칸이 오지 않으면 뺀다), 갱신 · 근거는 `cost` 조회로 읽은 플랜별 갱신일(없으면 뺀다).
 */
function PlanHead({ plan, renew, addHref }: {
  plan: { seatTotal?: number | null; used?: number; members?: number }
  renew: { renewOn: string | null; renewDays: number | null; from: 'PLAN' | 'SOFTWARE' | null } | undefined
  addHref: string | null
}) {
  const seat = plan.seatTotal != null && plan.used !== undefined
    ? ko.planHeadSeats(plan.used, plan.seatTotal)
    : plan.members !== undefined ? ko.planHeadMembers(plan.members) : null
  return (
    <span className="accounts__group-meta">
      {seat && <> · <span className="num">{seat}</span></>}
      {renew?.renewOn && (
        <>
          {' · '}{ko.planHeadRenew} <span className="num">{showDate(renew.renewOn)}</span>
          {renew.renewDays !== null && (
            <span className={`dday ${dayClass(renew.renewDays)}`}>
              {renew.renewDays < 0 ? `${ko.overdue} ${-renew.renewDays}${ko.daysUnit}` : dayText(renew.renewDays)}
            </span>
          )}
        </>
      )}
      {renew && (
        <span className="tag tag--quiet accounts__group-tag">
          {renew.from ? ko.planHeadFrom[renew.from] : ko.planRenewNone}
        </span>
      )}
      {addHref && <Link className="accounts__group-link" href={addHref}>{ko.addPlanContract}</Link>}
    </span>
  )
}
