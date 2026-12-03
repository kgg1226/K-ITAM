import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { canAssignManager, canManageAccount } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { listAssignablePeople } from '@/modules/directory/reads'
import { listAccessRecords, listAccounts, listManagerCandidates, listSharedResponsibleCandidates, listSoftware } from '../service'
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
  const [rows, people, software, candidates, responsibles] = await orNotFound(Promise.all([
    // 책임자 · 이관 대기 — 같은 이름일 때만 "조직 · 직책"(리뷰 R-57)
    listAccounts(ctx, { isShared: true }, { withResponsibleSub: true }),
    listAssignablePeople(ctx),
    manage ? listSoftware(ctx) : Promise.resolve([]),
    canAssignManager(ctx) ? listManagerCandidates(ctx) : Promise.resolve(null),
    manage ? listSharedResponsibleCandidates(ctx) : Promise.resolve([]),
  ]))
  // 고르기 줄의 "조직 · 직책"(03-decisions 13-99 · 리뷰 R-54)
  const peopleOpts = people.map((p) => ({ id: p.id, name: p.name, orgName: p.orgName, title: p.title }))

  const records = await Promise.all(
    // 이관을 기다리기만 하는 사람은 아직 책임자가 아니다 — 그 계정의 기록은 읽지 않는다(맡은 뒤에 본다). 그 사람에게 명단은
    // 숨김이다 — 빈 목록이 아니라 `null`(03-decisions 13-171 ②, 리뷰 R-76 다)
    rows.map(async (a) => [a.id, manage || a.shared?.can.record ? await listAccessRecords(ctx, a.id) : null] as const),
  )
  const byAccount = new Map(records)

  return (
    <section className="shared-page">
      <Tabs items={tabs} current="/accounts/shared" locale={locale} />
      <PageHead title={ko.sharedTitle} desc={ko.accessNeeded} />

      {/* 공용 계정 만들기는 담당자만 — 만든 사람이 임시 책임자, 고른 사람이 다르면 이관 확인까지 대기(03-flows 21, R-30).
          임직원과 이어지지 않은 계정(설치 때의 기본 계정)은 맡을 수 없어 단추 대신 한 줄 — 폼을 다 채운 뒤 막지 않는다(13-171 ③) */}
      {manage && (
        <div className="software__new">
          {ctx.personId === null ? (
            <p className="empty">{ko.sharedNeedsPerson}</p>
          ) : (
            <SharedNew
              software={software.map((s) => ({ id: s.id, name: s.name }))}
              people={peopleOpts}
              responsibles={responsibles.map((p) => ({ id: p.id, name: p.name }))}
            />
          )}
        </div>
      )}

      {rows.length === 0 ? (
        // 담당자가 아니면 자기가 맡거나 기다리는 계정만 온다 — 없으면 404 가 아니라 빈 안내(01-structure R-25)
        <p className="empty">{manage ? ko.sharedEmpty : ko.sharedNoneMine}</p>
      ) : (
        <ul className="shared-page__list">
          {rows.map((a) => (
            <li key={a.id}>
              <SharedCard
                locale={locale}
                account={a}
                people={peopleOpts}
                records={byAccount.get(a.id) ?? null}
                candidates={candidates}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
