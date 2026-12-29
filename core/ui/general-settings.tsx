'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { MyNotifyRowDto } from '@/core/app/settings/prefs'
import { settingsText as t } from '@/core/locales/ko'
import { Switch } from './switch'

/**
 * 일반 설정 › 받을 알림(screens core-settings "받을 알림", 03-decisions 7-4 · 13-391, 리뷰 R-333, 기준 그림 notify-merge-1229).
 * **본인이 끌 수 있는 종류만 줄로** — 수신 계정으로 지정되어 받는 종류다. 체크를 풀면 바로 저장된다.
 * 끌 수 없는 종류(관리 책임자 · 최고 관리자로 받는 종류)는 그 아래 "항상 받는 알림 n종" 한 줄로 접는다(기본 닫힘, details).
 * 펼치면 이유별 소제목 아래 종류 이름 태그 — 두 이유로 받는 종류는 "관리 책임자" 에 한 번만, 담당 소프트웨어는 그 태그의 title.
 * 메신저 발송은 관리자 설정 › 알림 · 메신저 한 곳에서만 변경한다 — `messengerHref` 는 최고 관리자에게만(그 탭으로 가는 회색 링크).
 */
export function MuteList({ rows, messengerHref = null }: { rows: MyNotifyRowDto[]; messengerHref?: string | null }) {
  if (rows.length === 0) return <p className="empty">{t.notifyNone}</p>
  const own = rows.filter((r) => r.canMute)
  const always = rows.filter((r) => !r.canMute)
  const groups = (['MANAGER', 'SUPERADMIN'] as const)
    .map((reason) => ({
      reason,
      rows: always.filter((r) => (reason === 'MANAGER' ? r.reasons.includes('MANAGER') : !r.reasons.includes('MANAGER'))),
    }))
    .filter((g) => g.rows.length > 0)
  return (
    <>
      {own.length > 0 && (
        <ul className="mute-list">
          {own.map((r) => <MuteRow key={r.kind} row={r} />)}
        </ul>
      )}
      {always.length > 0 && (
        <details className="mute-always">
          <summary>{t.alwaysOf(always.length)}</summary>
          {groups.map((g) => (
            <div key={g.reason} className="mute-always__group">
              <p className="mute-always__head">{t.reason[g.reason]}</p>
              <ul className="mute-always__tags">
                {g.rows.map((r) => (
                  <li key={r.kind} className="tag tag--quiet" title={g.reason === 'MANAGER' ? (r.managerOf ?? undefined) : undefined}>{r.label}</li>
                ))}
              </ul>
            </div>
          ))}
        </details>
      )}
      {messengerHref && <a className="mute-always__link" href={messengerHref}>{t.messengerLink}</a>}
    </>
  )
}

function MuteRow({ row }: { row: MyNotifyRowDto }) {
  const router = useRouter()
  const [on, setOn] = useState(!row.muted)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function toggle(next: boolean) {
    setBusy(true)
    setError('')
    setOn(next)
    const res = await fetch('/api/settings/mutes', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: row.kind, muted: !next }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? t.failed)
      setOn(!next)
      return
    }
    router.refresh()
  }

  const tags = row.reasons.map((r) => (r === 'MANAGER' && row.managerOf ? `${t.reason.MANAGER} · ${row.managerOf}` : t.reason[r]))
  return (
    <li className="mute-list__row">
      <label className="inline-check">
        <input type="checkbox" checked={on} disabled={busy} onChange={(e) => toggle(e.target.checked)} aria-label={row.label} />
        <b>{row.label}</b>
      </label>
      {tags.map((x) => <span key={x} className="tag tag--quiet">{x}</span>)}
      {error && <p className="field-error" role="alert">{error}</p>}
    </li>
  )
}

/** 일반 설정 › 화면 안내 — 닫아 둔 안내 n개 · "모두 다시 보기"(03-decisions U-23). 없으면 단추를 막는다. */
export function GuideReset({ count }: { count: number }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')

  async function reset() {
    setBusy(true)
    setError('')
    const res = await fetch('/api/settings/guides', { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) { setError(t.failed); return }
    setDone(t.guidesDone)
    router.refresh()
  }

  return (
    <div className="settings__inline">
      <span>{t.guidesCount(count)}</span>
      <button type="button" className="btn btn--sm" disabled={busy || count === 0} onClick={reset}>{t.guidesReset}</button>
      {done && <span className="field-done">{done}</span>}
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  )
}

/**
 * 일반 설정 › 화면 안내 — 대시보드 IP 제한 안내 띠를 켜고 끈다(03-decisions ⑩ S-14, 시안 Ex14). 끄면 대시보드의 "표시하지 않기" 와 같다.
 * 저장은 곧바로 — 실패하면 스위치를 되돌린다. 열쇠는 서버가 넘긴다(`IP_GUIDE`) — 이 조각이 DB 쪽 파일을 부르지 않게.
 */
export function GuideSwitch({ guideKey, shown }: { guideKey: string; shown: boolean }) {
  const router = useRouter()
  const [on, setOn] = useState(shown)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function change(next: boolean) {
    setBusy(true)
    setError('')
    setOn(next)
    const res = await fetch('/api/settings/guides', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: guideKey, dismissed: !next }),
    })
    setBusy(false)
    if (!res.ok) { setError(t.failed); setOn(!next); return }
    router.refresh()
  }

  return (
    <div className="settings__inline">
      <span>{t.ipGuide}</span>
      <Switch on={on} label={t.ipGuide} text={on ? t.ipGuideOn : t.ipGuideOff} disabled={busy} onChange={change} />
      {error && <span className="field-error" role="alert">{error}</span>}
    </div>
  )
}
