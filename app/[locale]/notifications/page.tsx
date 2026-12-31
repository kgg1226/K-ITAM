// 알림함(screens.md "알림함", 03-flows 17, 03-decisions ⑩ S-10, step-U U-12h, 정본 Ex12). 나에게 온 알림만 보인다.
// 받는 계정 정하기는 관리자 설정 › 알림 · 메신저 으로 옮겼다(2026-11-23 — E-6 대체, 단계 U-6).
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canReadInbox } from '@/core/domain/auth/policy'
import { NOTIFY_KINDS } from '@/core/domain/notify/kinds'
import { INBOX_TABS, groupByDay, pickInboxTab, type InboxTab } from '@/core/domain/notify/inbox-view'
import { kstToday } from '@/core/domain/day'
import { appendKeep, filterSentence, pickMany, type QueryValue } from '@/core/domain/multi-filter'
import { countInbox, listInbox } from '@/core/app/notify/inbox'
import { messengerLabel } from '@/core/app/notify'
import { common, inboxText as t } from '@/core/locales/ko'
import { InboxList, ReadAllButton } from '@/core/ui/inbox-list'
import { PageHead } from '@/core/ui/page-head'
import { FilterBar } from '@/core/ui/filter-bar'
import { CheckMenu } from '@/core/ui/check-menu'
import { ScrollToNow } from '@/core/ui/scroll-to-now'

/** 브라우저 탭 제목 — 화면 머리와 같은 상수(rulebook 04-ui "브라우저 탭 제목", 13-404 · 리뷰 R-357) */
export const metadata = { title: t.title }

export default async function NotificationsPage(props: {
  params: Promise<{ locale: string }>
  /** 탭(`tab=all`, 처음은 안 읽음) · 종류는 여럿 고른다(R-36) — `kind=a&kind=b`. 한 알림은 종류가 하나라 늘 OR */
  searchParams: Promise<{ tab?: string; kind?: QueryValue }>
}) {
  const ctx = await requireCtx()
  // 로그인한 누구나 연다 — 늘 자기 줄만 읽는다(05-questions X-5). 판정은 policy 한 곳에 둔다.
  if (!canReadInbox(ctx)) notFound()
  const q = await props.searchParams
  const kinds = pickMany(q.kind, NOTIFY_KINDS)
  const tab = pickInboxTab(q.tab)

  const { locale } = await props.params
  const [inbox, counts, messenger] = await Promise.all([
    listInbox(ctx, { unreadOnly: tab === 'unread', doneOnly: tab === 'done', kinds }),
    countInbox(ctx, { kinds }),
    messengerLabel(),
  ])
  // 결과 문장(13-7) — 종류만(탭은 하나만 고른다). 건수는 목록과 같은 조건으로 센 수(목록이 그리는 상한과 관계없이)
  const sentence = filterSentence([
    { subject: t.sentenceKind, labels: kinds.map((k) => common.notifyKind[k]), op: 'or' },
  ], tab === 'unread' ? counts.unread : tab === 'done' ? counts.done : counts.total)

  const base = `/${locale}/notifications`
  // 탭은 주소를 바꾸는 링크(U-12f 의 탭과 같은 꼴) — 고른 종류는 들고 간다. 처음 탭(안 읽음)은 주소에 적지 않는다
  const tabHref = (x: InboxTab) => {
    const p = appendKeep(new URLSearchParams(), { tab: x === 'unread' ? undefined : x, kind: kinds })
    return p.size ? `${base}?${p}` : base
  }
  const tabCount: Record<InboxTab, number> = { unread: counts.unread, all: counts.total, done: counts.done }

  return (
    <section className="inbox-page">
      {/* 머리 — 주 버튼 "모두 읽음" 하나 + ⋯ 의 "알림 설정"(S-2 2안: 제목 우측에 주 버튼 1개 + 더 보기) */}
      <PageHead
        title={<>{t.title}<span className="count">{t.unread(inbox.unread)}</span></>}
        desc={t.help}
        primary={<ReadAllButton unread={inbox.unread} />}
        more={[{ label: t.toSettings, href: `/${locale}/settings#notify` }]}
      />

      {/* 탭(S-10) — 안 읽음 · 전체 · 처리 완료(13-28 — 일이 끝난 알림 + 읽은 알리기 종류). 건수는 고른 종류 안에서 */}
      <nav className="tabs inbox__tabs" aria-label={t.tabsLabel}>
        {INBOX_TABS.map((x) => (
          <Link key={x} href={tabHref(x)} className={x === tab ? 'tabs__on' : undefined} aria-current={x === tab ? 'page' : undefined}>
            {t.tab[x]}
            <span className="tag tag--quiet tabs__mark">{tabCount[x]}</span>
          </Link>
        ))}
        <ScrollToNow box=".tabs" now=".tabs__on" />
      </nav>

      {/* 필터 줄(13-118) — 고르면 곧바로 거른다, "적용" 버튼 없음(S-1). 종류 고르기는 13-5 그대로. 720px 아래에서는 "거르기 n" 으로 접는다 */}
      <FilterBar label={t.title} keep={{ tab: tab === 'unread' ? undefined : tab }} picked={kinds.length > 0 ? 1 : 0}>
        <CheckMenu name="kind" label={t.filterKind} allLabel={t.filterAll} selected={kinds}
          options={NOTIFY_KINDS.map((k) => ({ value: k, label: common.notifyKind[k] }))} />
      </FilterBar>

      {sentence && <p className="filter-sentence" aria-label={common.filterOp.sentenceLabel}>{sentence}</p>}

      <InboxList
        groups={groupByDay(inbox.items, kstToday())}
        empty={tab === 'unread' ? t.emptyUnread : tab === 'done' ? t.emptyDone : t.empty}
        locale={locale}
        messenger={messenger}
      />
      <p className="form-help inbox__foot">{t.foot}</p>
    </section>
  )
}
