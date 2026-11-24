'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { ReceiverRowDto } from '@/core/app/notify/inbox'
import { common, inboxText as t, settingsText as st } from '@/core/locales/ko'

/**
 * 관리자 설정 › 알림 · Slack 의 "알림 수신 계정"(screens.md, 시안 AdminSettings, 03-flows 17).
 * 줄마다 저장한다 — 한 종류가 한 번의 저장이고 변경 이력 한 줄이다. Slack 발송은 줄마다 켜고 끄며 바로 저장된다.
 * `notify` 조회만 가능하면(`editable` 거짓) 정해진 계정 · Slack 발송을 글로만 보인다.
 */
export function ReceiverTable({ rows, editable }: { rows: ReceiverRowDto[]; editable: boolean }) {
  return (
    <section className="receivers" id="receivers">
      <h2 className="settings__sub">{st.receiversTitle}</h2>
      <div className="table-scroll">
        <table className="receivers__table">
          <thead>
            <tr>
              <th>{t.colKind}</th>
              <th>{t.colRoles}</th>
              <th>{t.colReceivers}</th>
              <th>{st.colSlack}</th>
              {editable && (
                <th>
                  <span className="sr-only">{t.save}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (editable ? <ReceiverRow key={r.kind} row={r} /> : <ReadOnlyRow key={r.kind} row={r} />))}
          </tbody>
        </table>
      </div>
      <p className="form-help">{st.receiversHelp}</p>
    </section>
  )
}

function ReadOnlyRow({ row }: { row: ReceiverRowDto }) {
  return (
    <tr>
      <th scope="row">{common.notifyKind[row.kind]}</th>
      <td>{row.need}</td>
      <td>
        {row.receivers.length === 0 ? (
          <span className="form-help">{t.fallbackNow}</span>
        ) : (
          row.receivers.map((r) => <span key={r.userId} className="tag tag--quiet">{r.label}</span>)
        )}
      </td>
      <td>{row.slack ? t.slack : '—'}</td>
    </tr>
  )
}

function ReceiverRow({ row }: { row: ReceiverRowDto }) {
  const router = useRouter()
  const [picked, setPicked] = useState<string[]>(row.receiverIds)
  const [slack, setSlack] = useState(row.slack)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const kindLabel = common.notifyKind[row.kind]
  const changed = [...picked].sort().join() !== [...row.receiverIds].sort().join()

  function toggle(id: string) {
    setDone('')
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function send(url: string, body: unknown): Promise<boolean> {
    setBusy(true)
    setError('')
    setDone('')
    const res = await fetch(url, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) })
    setBusy(false)
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? t.failed)
      return false
    }
    setDone(t.saved)
    router.refresh()
    return true
  }

  async function save() {
    await send('/api/notifications/receivers', { kind: row.kind, userIds: picked })
  }

  async function flipSlack(next: boolean) {
    setSlack(next)
    if (!(await send('/api/notifications/slack', { kind: row.kind, slack: next }))) setSlack(!next)
  }

  return (
    <tr>
      <th scope="row">{kindLabel}</th>
      <td>{row.need}</td>
      <td>
        {row.candidates.length === 0 ? (
          <span className="empty">{t.noCandidate}</span>
        ) : (
          <div className="receivers__people">
            {row.candidates.map((c) => (
              <label key={c.userId} className="inline-check">
                <input
                  type="checkbox"
                  aria-label={`${kindLabel} ${c.label}`}
                  checked={picked.includes(c.userId)}
                  onChange={() => toggle(c.userId)}
                />
                {c.label}
              </label>
            ))}
          </div>
        )}
        <p className="form-help">{row.receiverIds.length === 0 ? t.fallbackNow : t.fallback}</p>
        {done && <p className="field-done">{done}</p>}
        {error && <p className="field-error">{error}</p>}
      </td>
      <td>
        <label className="switch">
          <input
            type="checkbox"
            role="switch"
            checked={slack}
            disabled={busy}
            onChange={(e) => flipSlack(e.target.checked)}
            aria-label={st.slackOn(kindLabel)}
          />
          <span className="switch__track" aria-hidden="true" />
        </label>
      </td>
      <td className="num">
        <button type="button" className="btn" disabled={busy || !changed} onClick={save}>
          {t.save}
        </button>
      </td>
    </tr>
  )
}
