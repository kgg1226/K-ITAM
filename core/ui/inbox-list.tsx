'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { InboxItemDto } from '@/core/app/notify/inbox'
import type { DayGroup } from '@/core/domain/notify/inbox-view'
import { firstLine } from '@/core/domain/notify/inbox-view'
import { inboxHref } from '@/core/domain/notify/href'
import { isAnomalyKind } from '@/core/domain/notify/kinds'
import { Icon } from './nav-icon'
import { common, inboxText as t } from '@/core/locales/ko'

const KIND = common.notifyKind as Record<string, string>

/**
 * 링크로 떠난 줄(리뷰 R-91 가). 뒤로 가기로 알림함에 돌아오면 Next 의 클라이언트 라우터가 **떠나기 전에 받아 둔 화면**을 다시
 * 그린다 — 서버에 묻지 않으므로 떠난 줄이 안 읽음으로, 탭 · 머리 · 종 버튼의 건수가 그대로 남는다(브라우저 bfcache 가 아니다 — 문서
 * 요청도 화면 요청도 없고 창의 상태가 그대로 산다 — PR 에 잰 것을 적었다). 그래서 떠날 때 여기에 적고, 알림함이 다시
 * 그려질 때(`InboxList` 가 새로 붙을 때) 그 줄을 먼저 읽음으로 그린 뒤 읽음 요청이 끝나기를 기다려 화면을 서버에서 다시 읽는다.
 * 모듈 값이라 같은 창의 클라이언트 이동 동안만 산다 — 새로 고치면 비고, 그때는 서버가 이미 읽음으로 준다.
 */
const left: { ids: Set<string>; sent: Promise<unknown> } = { ids: new Set(), sent: Promise.resolve() }

/** 떠나는 줄의 읽음 표시 — 화면을 옮겨도 요청이 끝나게 `keepalive` 로 보내고, 돌아왔을 때 기다릴 수 있게 적어 둔다 */
function sendReadLeaving(id: string) {
  left.ids.add(id)
  const sent = fetch('/api/notifications/read', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ids: [id] }),
    keepalive: true,
  }).catch(() => undefined)
  left.sent = Promise.all([left.sent, sent])
}

/** 돌아와 다시 읽을 때 — 떠난 줄을 잊는다 */
function forgetLeft() {
  left.ids.clear()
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
/** `messenger` — 지금 선택한 메신저의 제품 이름. "메신저 발송" 태그의 title 로 어느 메신저인지 보인다(13-281). 사용 안 함이면 null */
export function InboxList({ groups, empty, locale, messenger = null }: {
  groups: DayGroup<InboxItemDto>[]; empty: string; locale: string; messenger?: string | null
}) {
  const router = useRouter()
  // 누른 줄을 바로 읽음으로 그린다. 서버 왕복을 기다리면 굵은 글씨가 잠깐 남는다.
  // 떠났다 돌아온 줄은 처음부터 읽음으로 그린다 — 다시 읽기를 기다리는 사이에 굵은 글씨가 보이지 않게
  const [readNow, setReadNow] = useState<string[]>(() => [...left.ids])
  const [error, setError] = useState('')

  // 돌아왔을 때 다시 읽는다 — 떠난 줄이 있을 때만. 읽음 요청이 끝난 뒤에 읽어야 건수가 줄어 있다
  useEffect(() => {
    if (left.ids.size === 0) return
    let live = true
    void left.sent.then(() => {
      if (!live) return
      forgetLeft()
      router.refresh()
    })
    return () => { live = false }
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
    sendReadLeaving(item.id)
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
                      <Line item={item} read={read} messenger={messenger} />
                      <span className="inbox__go" aria-hidden="true"><Icon name="chevron" size={16} /></span>
                    </Link>
                  ) : (
                    <details onToggle={(e) => (e.currentTarget.open ? open(item) : undefined)}>
                      <summary>
                        <Line item={item} read={read} messenger={messenger} />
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
function Line({ item, read, messenger }: { item: InboxItemDto; read: boolean; messenger: string | null }) {
  // 이상 행위 알림 셋은 주황 — 사고가 아니라 확인할 일이다(13-311). 메신저로도 가지만 빨강을 쓰지 않는다
  const dot = read ? 'inbox__dot' : isAnomalyKind(item.kind) ? 'inbox__dot inbox__dot--check' : item.slack ? 'inbox__dot inbox__dot--urgent' : 'inbox__dot inbox__dot--on'
  return (
    <>
      {/* 점은 꾸밈 — 안 읽음은 바탕 · 굵기와 글자("읽음" 없음)로도 갈린다 */}
      <span className={dot} aria-hidden="true" />
      <span className="inbox__main">
        <span className="inbox__head">
          <b className="inbox__kind">{KIND[item.kind] ?? item.kind}</b>
          <span className="inbox__title">{item.title}</span>
          {item.resolved && <span className="tag tag--ok">{t.resolvedTag}</span>}
          {item.slack && <span className="tag tag--warn" title={messenger ?? undefined}>{t.slack}</span>}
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
