import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { canAssignManager, canManageAccount } from '@/core/domain/auth/policy'
import { notFound } from 'next/navigation'
import { orNotFound } from '@/core/http/page-guard'
import { listAssignablePeople } from '@/modules/directory/reads'
import { listAccessRecords, listAccounts, listManagerCandidates, listSoftware } from '../service'
import { ko } from '../locales/ko'
import { SharedCard } from './shared-card'
import { SharedNew } from './shared-new'

/**
 * 공용계정. 사람에게 묶이지 않는 계정이라 **책임자가 반드시 있어야 하고**, 책임자가 바뀔 때 맡는 사람이 이관 확인에서
 * 접근 가능자 명단을 함께 적는다 — 03-flows 11 · 21, 05-questions U5-9 (ㄱ). 담당자(`software` 수정)는 모든 공용 계정을,
 * 그 밖의 사람은 자기가 책임자이거나 이관을 기다리는 계정만 본다(관리 책임자, 단계 U-5b).
 */
export default async function SharedListPage(props: {
  params: Promise<{ locale: string }>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/accounts/shared')
  const { locale } = await props.params
  const manage = canManageAccount(ctx)
  const [rows, people, software, candidates] = await orNotFound(Promise.all([
    listAccounts(ctx, { isShared: true }),
    listAssignablePeople(ctx),
    manage ? listSoftware(ctx) : Promise.resolve([]),
    canAssignManager(ctx) ? listManagerCandidates(ctx) : Promise.resolve(null),
  ]))
  // 담당자가 아니고 맡은 · 맡을 공용 계정도 없으면 화면이 없다 — 07-permissions
  if (!manage && rows.length === 0) notFound()
  const peopleOpts = people.map((p) => ({ id: p.id, name: p.name }))

  const records = await Promise.all(
    // 이관을 기다리기만 하는 사람은 아직 책임자가 아니다 — 그 계정의 기록은 읽지 않는다(맡은 뒤에 본다)
    rows.map(async (a) => [a.id, manage || a.shared?.can.record ? await listAccessRecords(ctx, a.id) : []] as const),
  )
  const byAccount = new Map(records)

  return (
    <section className="shared-page">
      <Tabs items={tabs} current="/accounts/shared" locale={locale} />
      <header className="software__head">
        <h1>{ko.sharedTitle}</h1>
        <p>{ko.accessNeeded}</p>
      </header>

      {/* 공용 계정 만들기는 담당자만 — 만들 때의 책임자는 형운님 결정 대기(캔버스 9-2)라 지금처럼 만든 사람이 정한다 */}
      {manage && (
        <div className="software__new">
          <SharedNew software={software.map((s) => ({ id: s.id, name: s.name }))} people={peopleOpts} />
        </div>
      )}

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
                candidates={candidates}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
