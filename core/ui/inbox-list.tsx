'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { InboxItemDto } from '@/core/app/notify/inbox'
import { common, inboxText as t } from '@/core/locales/ko'
import { showDate } from './date'

const KIND = common.notifyKind as Record<string, string>

/**
 * 알림함 목록(screens.md "알림함"). 줄을 펼치면 본문이 보이고 **그 줄이 읽음이 된다**(03-decisions E-2).
 * 읽음은 서버가 늘 자기 줄로 좁혀 고친다 — 화면은 고른 id 만 보낸다(절대 규칙 7).
 */
export function InboxList({ items, unread }: { items: InboxItemDto[]; unread: number }) {
  const router = useRouter()
  // 누른 줄을 바로 읽음으로 그린다. 서버 왕복을 기다리면 굵은 글씨가 잠깐 남는다.
  const [readNow, setReadNow] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function send(body: { ids: string[] } | { all: true }): Promise<boolean> {
    const res = await fetch('/api/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: t.failed }))
      setError(j.message ?? t.failed)
      return false
    }
    return true
  }

  async function open(item: InboxItemDto) {
    if (item.read || readNow.includes(item.id)) return
    setReadNow((prev) => [...prev, item.id])
    setError('')
    if (await send({ ids: [item.id] })) router.refresh()
    else setReadNow((prev) => prev.filter((id) => id !== item.id))
  }

  async function readAll() {
    setBusy(true)
    setError('')
    if (await send({ all: true })) router.refresh()
    setBusy(false)
  }

  if (items.length === 0) return <p className="empty">{t.empty}</p>

  return (
    <>
      <div className="inbox__tools">
        <button type="button" className="btn" disabled={busy || unread === 0} onClick={readAll}>
          {t.readAll}
        </button>
        {items.some((i) => i.slack) && <span className="form-help">{t.slackHelp}</span>}
      </div>
      {error && <p className="field-error">{error}</p>}
      <ul className="inbox">
        {items.map((item) => {
          const read = item.read || readNow.includes(item.id)
          return (
            <li key={item.id} className={read ? 'inbox__item' : 'inbox__item inbox__item--unread'}>
              <details onToggle={(e) => (e.currentTarget.open ? open(item) : undefined)}>
                <summary>
                  <span className="tag tag--quiet">{KIND[item.kind] ?? item.kind}</span>
                  {item.slack && <span className="tag">{t.slack}</span>}
                  {item.fallback !== 'NONE' && <span className="tag tag--pending">{t.fallbackTag[item.fallback]}</span>}
                  <span className="inbox__title">{item.title}</span>
                  <span className="inbox__time">{showDate(item.receivedAt)}</span>
                  {read && <span className="inbox__read">{t.read}</span>}
                </summary>
                <pre className="inbox__body">{item.body}</pre>
              </details>
            </li>
          )
        })}
      </ul>
    </>
  )
}
