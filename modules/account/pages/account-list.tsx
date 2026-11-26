import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { canManageAccount, canReadAllAccounts } from '@/core/domain/auth/policy'
import { listAssignablePeople } from '@/modules/directory/reads'
import { getAssignChoices, listAccounts, listReclaimPending, listSoftware } from '../service'
import type { AccountStatus } from '../dto'
import { ko } from '../locales/ko'
import { AccountRows } from './account-rows'
import { AssignBlock } from './assign-block'
import { AssignToPersonBlock } from './assign-to-person'
import { ReclaimBlock } from './reclaim-block'

const STATUSES: AccountStatus[] = ['ACTIVE', 'SUSPENDED', 'RELEASED']

type Query = {
  softwareId?: string
  personId?: string
  status?: string
  released?: string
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

  const softwareId = pick(q.softwareId, software.map((s) => s.id))
  const personId = all ? pick(q.personId, people.map((p) => p.id)) : undefined
  const [rows, reclaim, personHolds] = await Promise.all([
    listAccounts(ctx, {
      softwareId,
      personId,
      status: pick(q.status, STATUSES),
      includeReleased: q.released === '1',
    }),
    all ? listReclaimPending(ctx) : Promise.resolve([]),
    // "계정 있음" 은 상태 필터와 무관하게 센다 — 표가 정지만 보여도 활성 계정은 있다.
    canWrite && personId ? listAccounts(ctx, { personId }) : Promise.resolve([]),
  ])

  // 좁힌 소프트웨어와 사람. 여러 건을 한 번에 다루는 묶음이 이 둘로 갈린다.
  const focusSoftware = software.find((s) => s.id === softwareId)
  const focusPerson = people.find((p) => p.id === personId)

  const plans = software.flatMap((s) =>
    s.plans.map((p) => ({ id: p.id, softwareId: s.id, name: `${s.name} · ${p.name}` })),
  )

  return (
    <section className="accounts-page">
      <Tabs items={tabs} current="/accounts" locale={locale} />
      {/* 주 버튼은 U-12d(계정 목록을 조회 전용으로)에서 정한다 — 지금 할당은 아래 할당 묶음이 한다 */}
      <PageHead title={ko.accountTitle} desc={all ? ko.accountHelp : ko.accountHelpUser} />

      {/* 퇴사자가 들고 있는 계정을 맨 위에 둔다 — 놓치면 계정이 그대로 산다. */}
      {reclaim.length > 0 && <ReclaimBlock rows={reclaim} canWrite={canWrite} />}

      {all && (
        // 고르면 곧바로 거른다 — "적용" 버튼 없음(S-1). 상태 버튼은 05-questions U12-3 의 답을 받은 뒤
        <AutoFilter className="software__filter" label={ko.accountTitle}>
          <div>
            <label htmlFor="softwareId">{ko.colSoftware}</label>
            <select id="softwareId" name="softwareId" defaultValue={q.softwareId ?? ''}>
              <option value="">{ko.filterAll}</option>
              {software.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.name}
                </option>
              ))}
            </select>
          </div>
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
          <div>
            <label htmlFor="status">{ko.colStatus}</label>
            <select id="status" name="status" defaultValue={q.status ?? ''}>
              <option value="">{ko.filterAll}</option>
              {STATUSES.map((s) => (
                <option key={s} value={s}>
                  {ko.accountStatus[s]}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-check">
            <input type="checkbox" name="released" value="1" defaultChecked={q.released === '1'} />
            {ko.includeReleased}
          </label>
        </AutoFilter>
      )}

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
        <AccountRows
          rows={rows} plans={plans} canWrite={canWrite} showPerson={all}
          // 한 소프트웨어로 좁혔을 때만 직무로 고른다 — 03-flows 10
          jobRoles={focusSoftware && choices ? choices.jobRoles : undefined}
        />
      )}
    </section>
  )
}
