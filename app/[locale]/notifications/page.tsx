// 알림함(screens.md "알림함", 03-flows 17). 나에게 온 알림만 보인다. 받는 계정 정하기는 관리자 설정 › 알림 · Slack 으로
// 옮겼다(2026-11-23 — E-6 대체, 단계 U-6).
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canReadInbox } from '@/core/domain/auth/policy'
import { NOTIFY_KINDS, isNotifyKind } from '@/core/domain/notify/kinds'
import { countInbox, listInbox } from '@/core/app/notify/inbox'
import { common, inboxText as t } from '@/core/locales/ko'
import { InboxList } from '@/core/ui/inbox-list'
import { PageHead } from '@/core/ui/page-head'
import { AutoFilter } from '@/core/ui/auto-filter'
import { StatusFilter } from '@/core/ui/status-filter'

export default async function NotificationsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ unread?: string; kind?: string }>
}) {
  const ctx = await requireCtx()
  // 로그인한 누구나 연다 — 늘 자기 줄만 읽는다(05-questions X-5). 판정은 policy 한 곳에 둔다.
  if (!canReadInbox(ctx)) notFound()
  const q = await props.searchParams
  const kind = isNotifyKind(q.kind) ? q.kind : undefined

  const { locale } = await props.params
  const unreadOnly = q.unread === '1'
  const [inbox, counts] = await Promise.all([
    listInbox(ctx, { unreadOnly, kind }),
    countInbox(ctx, { kind }),
  ])

  return (
    <section className="inbox-page">
      <PageHead title={<>{t.title}<span className="count">{t.unread(inbox.unread)}</span></>} desc={t.help} />

      {/* 필터 버튼(03-decisions 13-5) — 전체 · 안 읽음. 처리 완료 탭은 U-12h(S-10) */}
      <StatusFilter
        path={`/${locale}/notifications`} param="unread" current={unreadOnly ? '1' : null} label={t.title}
        keep={{ kind }}
        items={[
          { value: null, label: t.filterAll, count: counts.total },
          { value: '1', label: t.filterUnread, count: counts.unread },
        ]}
      />

      {/* 고르면 곧바로 거른다 — "적용" 버튼 없음(S-1) */}
      <AutoFilter className="software__filter" label={t.title}>
        {unreadOnly && <input type="hidden" name="unread" value="1" />}
        <div>
          <label htmlFor="kind">{t.filterKind}</label>
          <select id="kind" name="kind" defaultValue={kind ?? ''}>
            <option value="">{t.filterAll}</option>
            {NOTIFY_KINDS.map((k) => (
              <option key={k} value={k}>
                {common.notifyKind[k]}
              </option>
            ))}
          </select>
        </div>
      </AutoFilter>

      <InboxList items={inbox.items} unread={inbox.unread} />
    </section>
  )
}
