import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { canManageAccount, canReadAllAccounts } from '@/core/domain/auth/policy'
import { listAssignablePeople } from '@/modules/directory/reads'
import { listAccounts, listReclaimPending, listSoftware } from '../service'
import type { AccountStatus } from '../dto'
import { ko } from '../locales/ko'
import { AccountRows } from './account-rows'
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

  const [software, people] = await Promise.all([
    listSoftware(ctx),
    all ? listAssignablePeople(ctx) : Promise.resolve([]),
  ])

  const [rows, reclaim] = await Promise.all([
    listAccounts(ctx, {
      softwareId: pick(q.softwareId, software.map((s) => s.id)),
      personId: all ? pick(q.personId, people.map((p) => p.id)) : undefined,
      status: pick(q.status, STATUSES),
      includeReleased: q.released === '1',
    }),
    all ? listReclaimPending(ctx) : Promise.resolve([]),
  ])

  const plans = software.flatMap((s) =>
    s.plans.map((p) => ({ id: p.id, softwareId: s.id, name: `${s.name} · ${p.name}` })),
  )

  return (
    <section className="accounts-page">
      <Tabs items={tabs} current="/accounts" locale={locale} />
      <header className="software__head">
        <h1>{ko.accountTitle}</h1>
        <p>{all ? ko.accountHelp : ko.accountHelpUser}</p>
      </header>

      {/* 퇴사자가 들고 있는 계정을 맨 위에 둔다 — 놓치면 계정이 그대로 산다. */}
      {reclaim.length > 0 && <ReclaimBlock rows={reclaim} canWrite={canWrite} />}

      {all && (
        <form className="software__filter" method="get">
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
          <button type="submit" className="btn">
            {ko.apply}
          </button>
        </form>
      )}

      {rows.length === 0 ? (
        <p className="empty">{ko.accountEmpty}</p>
      ) : (
        <AccountRows rows={rows} plans={plans} canWrite={canWrite} showPerson={all} />
      )}
    </section>
  )
}
