// 알림함(screens.md "알림함", 03-flows 17). 나에게 온 알림만 보인다. 받는 계정 정하기는 관리자 설정 › 알림 · Slack 으로
// 옮겼다(2026-11-23 — E-6 대체, 단계 U-6).
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canReadInbox } from '@/core/domain/auth/policy'
import { NOTIFY_KINDS } from '@/core/domain/notify/kinds'
import { filterSentence, pickMany, type QueryValue } from '@/core/domain/multi-filter'
import { countInbox, listInbox } from '@/core/app/notify/inbox'
import { common, inboxText as t } from '@/core/locales/ko'
import { InboxList } from '@/core/ui/inbox-list'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { HiddenKeep, StatusFilter } from '@/core/ui/status-filter'
import { CheckMenu } from '@/core/ui/check-menu'

export default async function NotificationsPage(props: {
  params: Promise<{ locale: string }>
  /** 종류는 여럿 고른다(R-36) — `kind=a&kind=b`. 한 알림은 종류가 하나라 늘 OR */
  searchParams: Promise<{ unread?: string; kind?: QueryValue }>
}) {
  const ctx = await requireCtx()
  // 로그인한 누구나 연다 — 늘 자기 줄만 읽는다(05-questions X-5). 판정은 policy 한 곳에 둔다.
  if (!canReadInbox(ctx)) notFound()
  const q = await props.searchParams
  const kinds = pickMany(q.kind, NOTIFY_KINDS)

  const { locale } = await props.params
  const unreadOnly = q.unread === '1'
  const [inbox, counts] = await Promise.all([
    listInbox(ctx, { unreadOnly, kinds }),
    countInbox(ctx, { kinds }),
  ])
  // 결과 문장(13-7) — 읽음 · 종류 모두 값이 하나뿐인 줄이라 OR. 건수는 목록과 같은 조건으로 센 수(목록이 그리는 상한과 관계없이)
  const sentence = filterSentence([
    { labels: unreadOnly ? [t.filterUnread] : [], op: 'or' },
    { subject: t.sentenceKind, labels: kinds.map((k) => common.notifyKind[k]), op: 'or' },
  ], unreadOnly ? counts.unread : counts.total)

  return (
    <section className="inbox-page">
      <PageHead title={<>{t.title}<span className="count">{t.unread(inbox.unread)}</span></>} desc={t.help} />

      {/* 필터 버튼(03-decisions 13-5 · 13-7) — 전체 · 안 읽음. 값이 하나뿐인 줄이라 OR 로 잠근다. 처리 완료 탭은 U-12h(S-10) */}
      <StatusFilter
        path={`/${locale}/notifications`} param="unread" selected={unreadOnly ? ['1'] : []} label={t.title}
        keep={{ kind: kinds }}
        items={[
          { value: null, label: t.filterAll, count: counts.total },
          { value: '1', label: t.filterUnread, count: counts.unread },
        ]}
      />

      {/* 고르면 곧바로 거른다 — "적용" 버튼 없음(S-1) */}
      <AutoFilter className="software__filter" label={t.title}>
        <HiddenKeep keep={{ unread: unreadOnly ? '1' : undefined }} />
        <CheckMenu name="kind" label={t.filterKind} allLabel={t.filterAll} selected={kinds}
          options={NOTIFY_KINDS.map((k) => ({ value: k, label: common.notifyKind[k] }))} />
      </AutoFilter>

      {sentence && <p className="filter-sentence" aria-label={common.filterOp.sentenceLabel}>{sentence}</p>}

      <InboxList items={inbox.items} unread={inbox.unread} />
    </section>
  )
}
