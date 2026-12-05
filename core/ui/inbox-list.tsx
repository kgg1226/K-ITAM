'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { InboxItemDto } from '@/core/app/notify/inbox'
import type { DayGroup } from '@/core/domain/notify/inbox-view'
import { firstLine } from '@/core/domain/notify/inbox-view'
import { inboxHref } from '@/core/domain/notify/href'
import { Icon } from './nav-icon'
import { common, inboxText as t } from '@/core/locales/ko'

const KIND = common.notifyKind as Record<string, string>

/**
 * 링크로 떠난 줄의 id — 알림함이 다시 그려질 때 읽는다(리뷰 R-91 가). 뒤로 가기는 Next 라우터가 캐시해 둔 앞 화면을 다시 쓴다 —
 * 같은 문서이고 `pageshow` 도 없다(브라우저 bfcache 가 아님, PR 에 잰 값). 그 화면은 떠나기 전의 서버 값(안 읽음 · 건수)이고,
 * 누른 줄을 읽음으로 그리던 상태는 화면이 새로 붙으며 사라진다. 그래서 떠날 때 id 를 남기고, 돌아와 붙을 때 다시 읽는다.
 * 담는 것은 알림 id 뿐이고 탭을 닫으면 사라진다(sessionStorage).
 */
const LEFT_KEY = 'k-itam:inbox-left'

function takeLeft(): string[] {
  try {
    const raw = sessionStorage.getItem(LEFT_KEY)
    sessionStorage.removeItem(LEFT_KEY)
    const ids: unknown = raw ? JSON.parse(raw) : []
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
  } catch {
    return []
  }
}

function keepLeft(id: string) {
  try {
    const raw = sessionStorage.getItem(LEFT_KEY)
    const ids: unknown = raw ? JSON.parse(raw) : []
    const prev = Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : []
    sessionStorage.setItem(LEFT_KEY, JSON.stringify([...new Set([...prev, id])].slice(-50)))
  } catch {
    // 저장소를 쓸 수 없으면(사생활 모드 등) 돌아왔을 때 새로 고쳐야 보인다 — 읽음은 서버에 들어갔다
  }
}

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
 * **누르면 그 알림이 읽음이 되고 해당 화면으로 간다**(S-10, 03-decisions 13-29 — 갈 곳은 알림을 만든 곳이 적었다). 갈 곳이
 * 없는 예전 알림은 줄을 펼쳐 본문 전체를 읽고, 펼치면 읽음이 된다(E-2). 이동한 화면이 볼 권한을 다시 따진다(절대 규칙 7).
 */
export function InboxList({ groups, empty, locale }: { groups: DayGroup<InboxItemDto>[]; empty: string; locale: string }) {
  const router = useRouter()
  // 누른 줄을 바로 읽음으로 그린다. 서버 왕복을 기다리면 굵은 글씨가 잠깐 남는다.
  const [readNow, setReadNow] = useState<string[]>([])
  const [error, setError] = useState('')

  // 돌아와 다시 붙으면(라우터 되돌림) 떠난 줄의 읽음을 한 번 더 보낸 뒤(떠나며 보낸 것이 아직 끝나지 않았을 수 있다 —
  // 같은 줄을 두 번 읽음으로 해도 같다) 서버 값으로 다시 그린다 — 줄과 탭 · 머리 · 종 버튼의 건수가 함께 바뀐다.
  // 여기서 `readNow` 를 바로 고치지 않는다 — 효과 안의 setState 는 한 번 더 그리게 되어 React 가 막는다(react-hooks/set-state-in-effect).
  // 브라우저가 문서째 되살린 때(`pageshow` 의 `persisted`)도 서버 값으로 다시 그린다
  useEffect(() => {
    const left = takeLeft()
    if (left.length > 0) void sendRead({ ids: left }).then(() => router.refresh())
    const onShow = (e: PageTransitionEvent) => { if (e.persisted) router.refresh() }
    window.addEventListener('pageshow', onShow)
    return () => window.removeEventListener('pageshow', onShow)
  }, [router])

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

  /** 링크로 떠나는 줄 — 읽음 표시를 보내고 기다리지 않는다. 화면을 옮겨도 요청이 끝나게 `keepalive` 로 보낸다 */
  function leave(item: InboxItemDto) {
    if (item.read || readNow.includes(item.id)) return
    setReadNow((prev) => [...prev, item.id])
    keepLeft(item.id)
    void fetch('/api/notifications/read', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ids: [item.id] }),
      keepalive: true,
    }).catch(() => undefined)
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
              // 그릴 때 한 번 더 거른다 — 앱 안 경로일 때만 링크(03-decisions 13-29)
              const go = inboxHref(locale, item.href)
              return (
                <li key={item.id} className={read ? 'inbox__item' : 'inbox__item inbox__item--unread'}>
                  {go ? (
                    <Link href={go} className="inbox__link" onClick={() => leave(item)}>
                      <Line item={item} read={read} />
                      <span className="inbox__go" aria-hidden="true"><Icon name="chevron" size={16} /></span>
                    </Link>
                  ) : (
                    <details onToggle={(e) => (e.currentTarget.open ? open(item) : undefined)}>
                      <summary>
                        <Line item={item} read={read} />
                      </summary>
                      <pre className="inbox__body">{item.body}</pre>
                    </details>
                  )}
                </li>
              )
            })}
          </ul>
        </section>
      ))}
    </>
  )
}

/** 줄 한 개의 글 — 링크 줄 · 펼치는 줄이 같은 모양을 쓴다 */
function Line({ item, read }: { item: InboxItemDto; read: boolean }) {
  const dot = read ? 'inbox__dot' : item.slack ? 'inbox__dot inbox__dot--urgent' : 'inbox__dot inbox__dot--on'
  return (
    <>
      {/* 점은 꾸밈 — 안 읽음은 바탕 · 굵기와 글자("읽음" 없음)로도 갈린다 */}
      <span className={dot} aria-hidden="true" />
      <span className="inbox__main">
        <span className="inbox__head">
          <b className="inbox__kind">{KIND[item.kind] ?? item.kind}</b>
          <span className="inbox__title">{item.title}</span>
          {item.resolved && <span className="tag tag--ok">{t.resolvedTag}</span>}
          {item.slack && <span className="tag tag--warn">{t.slack}</span>}
          {item.kind === 'MANAGER_ACTION' && <span className="tag tag--info">{t.superTag}</span>}
          {item.fallback !== 'NONE' && <span className="tag tag--pending">{t.fallbackTag[item.fallback]}</span>}
        </span>
        <span className="inbox__line">{firstLine(item.body)}</span>
      </span>
      <span className="inbox__time">{item.receivedAt.slice(11, 16)}</span>
      {read && <span className="inbox__read">{t.read}</span>}
    </>
  )
}
