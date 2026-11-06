import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { canManageAccount } from '@/core/domain/auth/policy'
import { notFound } from 'next/navigation'
import { orNotFound } from '@/core/http/page-guard'
import { listAssignablePeople } from '@/modules/directory/reads'
import { listAccessRecords, listAccounts, listSoftware } from '../service'
import { ko } from '../locales/ko'
import { SharedCard } from './shared-card'
import { SharedNew } from './shared-new'

/**
 * 공용계정. 사람에게 묶이지 않는 계정이라 **책임자가 반드시 있어야 하고**,
 * 책임자를 바꿀 때 접근 가능자 명단을 함께 받는다 — 03-flows 11.
 */
export default async function SharedListPage(props: {
  params: Promise<{ locale: string }>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/accounts/shared')
  const { locale } = await props.params
  // 접근자 명단은 담당자만 본다. 권한이 없으면 화면 자체를 숨긴다 — 07-permissions.
  if (!canManageAccount(ctx)) notFound()

  const [rows, people, software] = await orNotFound(Promise.all([
    listAccounts(ctx, { isShared: true }),
    listAssignablePeople(ctx),
    listSoftware(ctx),
  ]))
  const peopleOpts = people.map((p) => ({ id: p.id, name: p.name }))

  const records = await Promise.all(
    rows.map(async (a) => [a.id, await listAccessRecords(ctx, a.id)] as const),
  )
  const byAccount = new Map(records)

  return (
    <section className="shared-page">
      <Tabs items={tabs} current="/accounts/shared" locale={locale} />
      <header className="software__head">
        <h1>{ko.sharedTitle}</h1>
        <p>{ko.accessNeeded}</p>
      </header>

      <div className="software__new">
        <SharedNew software={software.map((s) => ({ id: s.id, name: s.name }))} people={peopleOpts} />
      </div>

      {rows.length === 0 ? (
        <p className="empty">{ko.sharedEmpty}</p>
      ) : (
        <ul className="shared-page__list">
          {rows.map((a) => (
            <li key={a.id}>
              <SharedCard
                account={a}
                people={peopleOpts}
                records={byAccount.get(a.id) ?? []}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
