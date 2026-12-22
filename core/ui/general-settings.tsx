'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { MyNotifyRowDto } from '@/core/app/settings/prefs'
import { settingsText as t } from '@/core/locales/ko'
import { Switch } from './switch'

/**
 * 일반 설정 › 받을 알림(screens.md, 시안 Settings, 03-decisions 7-4). 체크가 켜진 것이 "받음" 이다.
 * 수신 계정으로 받는 줄만 끌 수 있고, 체크를 풀면 바로 저장된다. 관리 책임자 · 최고 관리자로 받는 줄은 "끌 수 없음".
 * `slackSwitch` 는 최고 관리자에게만 참이다 — 줄마다 "메신저 발송" 스위치(03-decisions ⑩ S-12, 정본 Ex14, 13-281). 관리자 설정 › 알림 · 메신저 의
 * 같은 값(`app_setting.notifyChannels.slack`)을 같은 api 로 고친다 — 판정 · 이력도 그 service 가 한다.
 */
export function MuteList({ rows, slackSwitch = false }: { rows: MyNotifyRowDto[]; slackSwitch?: boolean }) {
  if (rows.length === 0) return <p className="empty">{t.notifyNone}</p>
  return (
    <ul className="mute-list">
      {rows.map((r) => <MuteRow key={r.kind} row={r} slackSwitch={slackSwitch} />)}
    </ul>
  )
}

function SlackSwitch({ row }: { row: MyNotifyRowDto }) {
  const router = useRouter()
  const [on, setOn] = useState(row.slack)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function change(next: boolean) {
    setBusy(true)
    setError('')
    setOn(next)
    const res = await fetch('/api/notifications/slack', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: row.kind, slack: next }),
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

  return (
    <span className="mute-list__slack">
      <span className="mute-list__slack-label" aria-hidden="true">{t.slackSend}</span>
      <Switch on={on} label={t.slackSendOf(row.label)} disabled={busy || row.slackLocked} onChange={change} />
      {error && <span className="field-error" role="alert">{error}</span>}
    </span>
  )
}

function MuteRow({ row, slackSwitch }: { row: MyNotifyRowDto; slackSwitch: boolean }) {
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
        <input
          type="checkbox"
          checked={row.canMute ? on : true}
          disabled={!row.canMute || busy}
          onChange={(e) => toggle(e.target.checked)}
          aria-label={row.label}
        />
        <b>{row.label}</b>
      </label>
      {tags.map((x) => <span key={x} className="tag tag--quiet">{x}</span>)}
      {!row.canMute && <span className="mute-list__locked">{t.locked}</span>}
      {slackSwitch && <SlackSwitch row={row} />}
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
