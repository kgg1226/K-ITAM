import Link from 'next/link'
import { requireCtx } from '@/core/auth/require-ctx'
import { tabsOf } from '@/core/slots'
import { Tabs } from '@/core/ui/tabs'
import { PageHead } from '@/core/ui/page-head'
import { canAssignManager, canManageAccount } from '@/core/domain/auth/policy'
import { orNotFound } from '@/core/http/page-guard'
import { sharedAccountsHref } from '@/core/ui/links'
import { PICK_ASSIGNABLE, PICK_MANAGER } from '@/modules/directory/reads'
import { listAccessRecords, listAccounts, listSoftware } from '../service'
import { ko } from '../locales/ko'
import { SharedCard } from './shared-card'
import { SharedNew } from './shared-new'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: ko.sharedTitle }

/**
 * 공용계정. 사람에게 묶이지 않는 계정이라 **책임자가 반드시 있어야 하고**, 책임자가 바뀔 때 맡는 사람이 이관 확인에서
 * 접근 가능자 명단을 함께 적는다 — 03-flows 11 · 21, 05-questions U5-9 (ㄱ). 담당자(`software` 수정)는 모든 공용 계정을,
 * 그 밖의 사람은 자기가 책임자이거나 이관을 기다리는 계정만 본다(관리 책임자, 단계 U-5b).
 */
export default async function SharedListPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ new?: string }>
}) {
  const ctx = await requireCtx()
  const tabs = tabsOf(ctx, '/accounts/shared')
  const { locale } = await props.params
  const manage = canManageAccount(ctx)
  // 등록은 담당자만 — 만든 사람이 임시 책임자, 고른 사람이 다르면 이관 확인까지 대기(03-flows 21, R-30). 임직원과 연결되지 않은 계정은
  // 책임자가 될 수 없어 최고 관리자만 등록하고, 고른 사람이 바로 책임자가 된다
  const canCreate = manage && (ctx.personId !== null || canAssignManager(ctx))
  const adding = canCreate && (await props.searchParams).new === '1'
  const [rows, software] = await orNotFound(Promise.all([
    // 책임자 · 이관 대기 — 같은 이름일 때만 "조직 · 직책"(리뷰 R-57)
    listAccounts(ctx, { isShared: true }, { withResponsibleSub: true }),
    adding ? listSoftware(ctx) : Promise.resolve([]),
  ]))
  // 책임자 후보는 찾을 때 불러온다(검색형 사람 선택, 13-362 · 리뷰 R-280) — 임직원 전원을 화면에 싣지 않는다
  const managerSource = canAssignManager(ctx) ? PICK_MANAGER : null

  const records = await Promise.all(
    // 이관을 기다리기만 하는 사람은 아직 책임자가 아니다 — 그 계정의 기록은 읽지 않는다(맡은 뒤에 본다). 그 사람에게 명단은
    // 숨김이다 — 빈 목록이 아니라 `null`(03-decisions 13-171 ②, 리뷰 R-76 다)
    rows.map(async (a) => [a.id, manage || a.shared?.can.record ? await listAccessRecords(ctx, a.id) : null] as const),
  )
  const byAccount = new Map(records)

  return (
    <section className="shared-page">
      <Tabs items={tabs} current="/accounts/shared" locale={locale} />
      <PageHead
        title={ko.sharedTitle}
        primary={canCreate ? <Link className="btn btn--primary" href={sharedAccountsHref(locale, { new: '1' })} scroll={false}>{ko.addShared}</Link> : undefined}
      />

      {/* 최고 관리자가 아닌 연결되지 않은 계정에게는 버튼 대신 한 줄 — 폼을 다 채운 뒤 막지 않는다(13-171 ③) */}
      {manage && !canCreate && <p className="empty">{ko.sharedNeedsPerson}</p>}
      {adding && (
        <SharedNew
          software={software.map((s) => ({ id: s.id, name: s.name }))}
          pickSource={PICK_ASSIGNABLE}
          responsibleSource={PICK_MANAGER}
          mine={ctx.personId}
          closeHref={sharedAccountsHref(locale)}
        />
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
                pickSource={PICK_ASSIGNABLE}
                records={byAccount.get(a.id) ?? null}
                managerSource={managerSource}
              />
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
