import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { HiddenKeep, StatusFilter } from '@/core/ui/status-filter'
import { SummaryCard, SummaryCards } from '@/core/ui/summary-card'
import { CheckMenu } from '@/core/ui/check-menu'
import { appendKeep, filterSentence, listOf, pickMany, pickOp, type QueryValue } from '@/core/domain/multi-filter'
import { canManageAccount, canReadAllAccounts } from '@/core/domain/auth/policy'
import { listAssignablePeople } from '@/modules/directory/reads'
import { countAccountsByView, getAssignChoices, listAccounts, listReclaimPending, listSoftware, type AccountFilter } from '../service'
import type { AccountStatus } from '../dto'
import { ko } from '../locales/ko'
import { AccountRows } from './account-rows'
import { AssignBlock } from './assign-block'
import { AssignToPersonBlock } from './assign-to-person'
import { ReclaimBlock } from './reclaim-block'

const STATUSES: AccountStatus[] = ['ACTIVE', 'SUSPENDED', 'RELEASED']
/** 계정 상태의 기본 — 활성 · 비활성(해제됨 제외). 다 풀면 `ALL`(전체, 해제됨 포함)을 적는다(예전 주소와 같다) */
const STATUS_DEFAULT: AccountStatus[] = ['ACTIVE', 'SUSPENDED']
/**
 * 필터 버튼(03-decisions 13-4 · 13-7) — 할 일 줄: 확인 필요(기본) · 관리 전용. 한 계정이 둘을 함께 가질 수 있어 OR · AND 를 고른다.
 * "전체" 는 줄을 모두 푼다 — 주소에는 `view=all`(예전 주소와 같다). 아무것도 없으면 기본 "확인 필요"
 */
const VIEWS = ['check', 'admin'] as const
type View = (typeof VIEWS)[number]
const VIEW_DEFAULT: View[] = ['check']

type Query = {
  /** 소프트웨어 · 계정 상태는 여럿 고른다(R-36) — 값이 하나뿐인 줄이라 늘 OR */
  softwareId?: QueryValue
  personId?: string
  /** 계정 상태 — 비우면 활성 · 비활성(기본), `ALL` 이면 해제됨까지 */
  status?: QueryValue
  view?: QueryValue
  viewOp?: QueryValue
}

function pick<T extends string>(value: string | undefined, allowed: readonly T[]): T | undefined {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : undefined
}

/**
 * 계정 관리. **양방향 조회** — 소프트웨어로도 사람으로도 좁힌다(screens.md).
 * USER 는 자기 계정만 보이므로 필터를 숨긴다.
 *
 * 좁힌 쪽에 따라 여러 건을 한 번에 다루는 묶음이 나온다(03-flows 10 "여러 건을 한 번에").
 * 사람으로 좁히면 그 사람에게 소프트웨어 여러 개, 소프트웨어로 좁히면 할당 묶음과 직무로 고르기.
 * 좁히지 않으면 직무로 고르지 않는다 — 여러 소프트웨어의 계정이 함께 골라진다.
 */
export default async function AccountListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<Query>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/accounts')
  const { locale } = await props.params
  const q = await props.searchParams
  const all = canReadAllAccounts(ctx)
  const canWrite = canManageAccount(ctx)

  const [software, people, choices] = await Promise.all([
    listSoftware(ctx),
    all ? listAssignablePeople(ctx) : Promise.resolve([]),
    canWrite ? getAssignChoices(ctx) : Promise.resolve(null),
  ])

  const softwareIds = pickMany(q.softwareId, software.map((s) => s.id))
  // 하나만 골랐으면 그 소프트웨어로 좁힌 것이다 — 할당 묶음 · 직무로 고르기가 나온다(03-flows 10)
  const softwareId = softwareIds.length === 1 ? softwareIds[0] : undefined
  const personId = all ? pick(q.personId, people.map((p) => p.id)) : undefined
  // 계정 상태(R-36) — 여럿 고른다. 없으면 기본(활성 · 비활성), `ALL` 이면 셋 다
  const statusRaw = listOf(q.status)
  const statuses = statusRaw.includes('ALL') ? STATUSES : statusRaw.length === 0 ? STATUS_DEFAULT : pickMany(statusRaw, STATUSES)
  // 필터 버튼(13-4 · 13-7). 버튼은 모든 계정을 보는 사람에게만 — 일반 임직원은 자기 계정만 본다
  const viewRaw = listOf(q.view)
  const views: View[] = !all || viewRaw.includes('all') ? [] : viewRaw.length === 0 ? VIEW_DEFAULT : pickMany(viewRaw, VIEWS)
  const viewOp = pickOp(q.viewOp, true)
  const base: AccountFilter = {
    softwareId,
    softwareIds: softwareIds.length > 1 ? softwareIds : undefined,
    personId,
    statuses,
  }
  const [rows, reclaim, personHolds, counts] = await Promise.all([
    listAccounts(ctx, { ...base, needsCheck: views.includes('check'), adminOnly: views.includes('admin'), viewOp }),
    all ? listReclaimPending(ctx) : Promise.resolve([]),
    // "계정 있음" 은 상태 필터와 무관하게 센다 — 표가 정지만 보여도 활성 계정은 있다.
    canWrite && personId ? listAccounts(ctx, { personId }) : Promise.resolve([]),
    all ? countAccountsByView(ctx, base) : Promise.resolve(null),
  ])
  // 다른 줄의 고른 값 — 주소에는 기본과 다를 때만 적는다
  const statusKeep = statuses.length === STATUSES.length ? ['ALL']
    : statuses.length === STATUS_DEFAULT.length && STATUS_DEFAULT.every((v) => statuses.includes(v)) ? undefined : statuses
  const viewKeep = {
    view: views.length === 0 ? 'all' : views.length === 1 && views[0] === 'check' ? undefined : views,
    viewOp: views.length > 1 && viewOp === 'and' ? 'and' : undefined,
  }
  const viewLabel: Record<View, string> = { check: ko.accountViewCheck, admin: ko.accountViewAdmin }
  // 요약 카드(S-3) — 필터 버튼과 같은 건수. 누르면 그 버튼만 고른 목록(다른 줄의 고른 값은 그대로)
  const listPath = `/${locale}/accounts`
  const viewHref = (view: string | undefined) => {
    const qs = appendKeep(new URLSearchParams(), { softwareId: softwareIds, personId: q.personId, status: statusKeep, view }).toString()
    return qs ? `${listPath}?${qs}` : listPath
  }
  const onlyCheck = views.length === 1 && views[0] === 'check'
  // 결과 문장(13-7) — 예: "확인 필요 AND 관리 전용 · AND 상태가 활성 OR 비활성 → 1건"
  const sentence = all ? filterSentence([
    { labels: views.map((v) => viewLabel[v]), op: viewOp },
    { subject: ko.sentenceStatus, labels: statuses.map((st) => ko.accountStatus[st]), op: 'or' },
    { subject: ko.sentenceSoftware, labels: softwareIds.map((id) => software.find((x) => x.id === id)!.name), op: 'or' },
    { subject: ko.sentencePerson, labels: personId ? [people.find((p) => p.id === personId)!.name] : [], op: 'or' },
  ], rows.length) : null

  // 좁힌 소프트웨어와 사람. 여러 건을 한 번에 다루는 묶음이 이 둘로 갈린다.
  const focusSoftware = software.find((s) => s.id === softwareId)
  const focusPerson = people.find((p) => p.id === personId)

  const plans = software.flatMap((s) =>
    s.plans.map((p) => ({ id: p.id, softwareId: s.id, name: `${s.name} · ${p.name}` })),
  )

  return (
    <section className="accounts-page">
      <Tabs items={tabs} current="/accounts" locale={locale} />
      {/* 주 버튼("계정 등록")이 무엇을 여는지는 05-questions U12-10 의 답을 기다린다 — 그때까지 할당은 아래 할당 묶음이 한다 */}
      <PageHead title={ko.accountTitle} desc={all ? ko.accountHelp : ko.accountHelpUser} />

      {/* 요약 카드(S-3) — 머리 바로 아래(정본 Ex04) */}
      {counts && (
        <SummaryCards label={ko.accountCardsLabel}>
          <SummaryCard
            label={ko.cardReclaim} value={counts.check} sub={ko.cardReclaimSub}
            tone={counts.check > 0 ? 'danger' : null} href={viewHref(undefined)} current={onlyCheck}
          />
          <SummaryCard label={ko.cardAllAccounts} value={counts.all} href={viewHref('all')} current={views.length === 0} />
        </SummaryCards>
      )}

      {/* 퇴사자가 들고 있는 계정을 맨 위에 둔다 — 놓치면 계정이 그대로 산다. */}
      {reclaim.length > 0 && <ReclaimBlock rows={reclaim} canWrite={canWrite} />}

      {counts && (
        // 필터 버튼(13-4 · 13-7) — 확인 필요(기본) · 전체 · 관리 전용. 확인 필요는 위 회수 대기와 같은 기준이다. 둘을 함께 고르면 OR · AND
        <StatusFilter
          path={`/${locale}/accounts`} param="view" selected={views} op={viewOp} overlappable
          defaults={VIEW_DEFAULT} emptyToken="all" label={ko.accountTitle}
          keep={{ softwareId: softwareIds, personId: q.personId, status: statusKeep }}
          items={[
            { value: 'check', label: ko.accountViewCheck, count: counts.check },
            { value: null, label: ko.filterAll, count: counts.all },
            { value: 'admin', label: ko.accountViewAdmin, count: counts.admin },
          ]}
        />
      )}

      {all && (
        // 고르면 곧바로 거른다 — "적용" 버튼 없음(S-1). 체크 펼침 목록은 닫을 때 거른다
        <AutoFilter className="software__filter" label={ko.accountTitle}>
          <HiddenKeep keep={viewKeep} />
          <CheckMenu name="softwareId" label={ko.colSoftware} allLabel={ko.filterAll} selected={softwareIds}
            options={software.map((x) => ({ value: x.id, label: x.name }))} />
          <div>
            <label htmlFor="personId">{ko.colPerson}</label>
            <select id="personId" name="personId" defaultValue={q.personId ?? ''}>
              <option value="">{ko.filterAll}</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
          {/* 계정 상태 — 기본 활성 · 비활성(해제됨 제외). 다 풀면 전체(해제됨 포함) */}
          <CheckMenu name="status" label={ko.colStatus} allLabel={ko.accountStatusAll} selected={statuses} emptyToken="ALL"
            options={STATUSES.map((st) => ({ value: st, label: ko.accountStatus[st] }))} />
        </AutoFilter>
      )}

      {sentence && <p className="filter-sentence" aria-label={ko.filterOp.sentenceLabel}>{sentence}</p>}

      {canWrite && choices && (
        <div className="accounts__many">
          {focusPerson && (
            <AssignToPersonBlock
              person={{ id: focusPerson.id, name: focusPerson.name }}
              software={software.map((s) => ({
                id: s.id, name: s.name, plans: s.plans.map((p) => ({ id: p.id, name: p.name ?? '—' })),
              }))}
              hasAccountIn={[...new Set(personHolds.map((r) => r.softwareId))]}
            />
          )}
          {focusSoftware && (
            <AssignBlock
              softwareId={focusSoftware.id}
              plans={focusSoftware.plans.map((p) => ({ id: p.id, name: p.name ?? '—' }))}
              choices={choices}
            />
          )}
          {!focusPerson && !focusSoftware && <p className="form-help">{ko.narrowToAssign}</p>}
        </div>
      )}

      {rows.length === 0 ? (
        <p className="empty">{ko.accountEmpty}</p>
      ) : (
        // 조회 전용(S-6) — 플랜 · 관리자 · 좌석 · 상태는 소프트웨어 상세의 같은 표에서 바꾼다. 행 끝은 처리할 줄에만
        <AccountRows
          readOnly
          rows={rows} plans={plans} canWrite={canWrite} showPerson={all}
          // 한 소프트웨어로 좁혔을 때만 직무로 고른다 — 03-flows 10
          jobRoles={focusSoftware && choices ? choices.jobRoles : undefined}
        />
      )}
    </section>
  )
}
