'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { InboxItemDto } from '@/core/app/notify/inbox'
import type { DayGroup } from '@/core/domain/notify/inbox-view'
import { firstLine } from '@/core/domain/notify/inbox-view'
import { common, inboxText as t } from '@/core/locales/ko'

const KIND = common.notifyKind as Record<string, string>

/** 읽음 표시를 서버에 보낸다. 서버는 늘 자기 줄로 좁혀 고친다 — 화면은 고른 id 만 보낸다(절대 규칙 7). */
async function sendRead(body: { ids: string[] } | { all: true }): Promise<string> {
  const res = await fetch('/api/notifications/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.ok) return ''
  const j = (await res.json().catch(() => null)) as { message?: string } | null
  return j?.message ?? t.failed
}

/** 머리의 주 버튼 "모두 읽음" — 지금 안 읽은 내 알림을 한 번에 읽음으로(screens "알림함") */
export function ReadAllButton({ unread }: { unread: number }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function readAll() {
    setBusy(true)
    setError('')
    const failed = await sendRead({ all: true })
    setBusy(false)
    if (failed) setError(failed)
    else router.refresh()
  }

  return (
    <>
      <button type="button" className="btn" disabled={busy || unread === 0} onClick={readAll}>{t.readAll}</button>
      {error && <span className="field-error" role="alert">{error}</span>}
    </>
  )
}

/**
 * 알림함 목록(screens.md "알림함", 정본 Ex12). **일자별 묶음** 카드 — 줄마다 점 · 종류 · 제목 · 꼬리표 · 본문 첫 줄 · 시각.
 * 줄을 펼치면 본문 전체가 보이고 **그 줄이 읽음이 된다**(03-decisions E-2). 누르면 해당 화면으로 가는 것은
 * 05-questions U12-29 의 답 뒤다 — 지금 알림에는 갈 주소가 없다.
 */
export function InboxList({ groups, empty }: { groups: DayGroup<InboxItemDto>[]; empty: string }) {
  const router = useRouter()
  // 누른 줄을 바로 읽음으로 그린다. 서버 왕복을 기다리면 굵은 글씨가 잠깐 남는다.
  const [readNow, setReadNow] = useState<string[]>([])
  const [error, setError] = useState('')

  async function open(item: InboxItemDto) {
    if (item.read || readNow.includes(item.id)) return
    setReadNow((prev) => [...prev, item.id])
    setError('')
    const failed = await sendRead({ ids: [item.id] })
    if (!failed) router.refresh()
    else {
      setError(failed)
      setReadNow((prev) => prev.filter((id) => id !== item.id))
    }
  }

  if (groups.length === 0) return <p className="empty">{empty}</p>

  return (
    <>
      {error && <p className="field-error" role="alert">{error}</p>}
      {groups.map((g) => (
        <section key={g.day} className="inbox__day" aria-label={g.label}>
          <h2 className="inbox__day-title">{g.label}</h2>
          <ul className="inbox">
            {g.items.map((item) => {
              const read = item.read || readNow.includes(item.id)
              const dot = read ? 'inbox__dot' : item.slack ? 'inbox__dot inbox__dot--urgent' : 'inbox__dot inbox__dot--on'
              return (
                <li key={item.id} className={read ? 'inbox__item' : 'inbox__item inbox__item--unread'}>
                  <details onToggle={(e) => (e.currentTarget.open ? open(item) : undefined)}>
                    <summary>
                      {/* 점은 꾸밈 — 안 읽음은 바탕 · 굵기와 글자("읽음" 없음)로도 갈린다 */}
                      <span className={dot} aria-hidden="true" />
                      <span className="inbox__main">
                        <span className="inbox__head">
                          <b className="inbox__kind">{KIND[item.kind] ?? item.kind}</b>
                          <span className="inbox__title">{item.title}</span>
                          {item.slack && <span className="tag tag--warn">{t.slack}</span>}
                          {item.kind === 'MANAGER_ACTION' && <span className="tag tag--info">{t.superTag}</span>}
                          {item.fallback !== 'NONE' && <span className="tag tag--pending">{t.fallbackTag[item.fallback]}</span>}
                        </span>
                        <span className="inbox__line">{firstLine(item.body)}</span>
                      </span>
                      <span className="inbox__time">{item.receivedAt.slice(11, 16)}</span>
                      {read && <span className="inbox__read">{t.read}</span>}
                    </summary>
                    <pre className="inbox__body">{item.body}</pre>
                  </details>
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </>
  )
}
