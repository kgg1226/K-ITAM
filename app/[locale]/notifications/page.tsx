// 알림함(screens.md "알림함", 03-flows 17). 나에게 온 알림만 보인다. 시스템 운영자에게는 아래에
// "받는 계정 정하기" 표가 더 보인다(03-decisions E-6) — 새 화면을 만들지 않는다.
import { notFound } from 'next/navigation'
import { requireCtx } from '@/core/auth/require-ctx'
import { canAssignNotification, canReadInbox } from '@/core/domain/auth/policy'
import { NOTIFY_KINDS, isNotifyKind } from '@/core/domain/notify/kinds'
import { listInbox, listReceiverRows } from '@/core/app/notify/inbox'
import { common, inboxText as t } from '@/core/locales/ko'
import { InboxList } from '@/core/ui/inbox-list'
import { ReceiverTable } from '@/core/ui/receiver-table'

export default async function NotificationsPage(props: {
  params: Promise<{ locale: string }>
  searchParams: Promise<{ unread?: string; kind?: string }>
}) {
  const ctx = await requireCtx()
  // 로그인한 누구나 연다 — 늘 자기 줄만 읽는다(05-questions X-5). 판정은 policy 한 곳에 둔다.
  if (!canReadInbox(ctx)) notFound()
  const q = await props.searchParams
  const kind = isNotifyKind(q.kind) ? q.kind : undefined

  const [inbox, rows] = await Promise.all([
    listInbox(ctx, { unreadOnly: q.unread === '1', kind }),
    canAssignNotification(ctx) ? listReceiverRows(ctx) : Promise.resolve(null),
  ])

  return (
    <section className="inbox-page">
      <header className="software__head">
        <h1>
          {t.title}
          <span className="count">{t.unread(inbox.unread)}</span>
        </h1>
        <p>{t.help}</p>
      </header>

      <form className="software__filter" method="get">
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
        <label className="inline-check">
          <input type="checkbox" name="unread" value="1" defaultChecked={q.unread === '1'} />
          {t.unreadOnly}
        </label>
        <button type="submit" className="btn">
          {t.apply}
        </button>
      </form>

      <InboxList items={inbox.items} unread={inbox.unread} />

      {rows && <ReceiverTable rows={rows} />}
    </section>
  )
}
