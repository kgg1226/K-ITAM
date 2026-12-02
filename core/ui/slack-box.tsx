'use client'

import { useId, useState } from 'react'
import type { SlackStatusDto } from '@/core/app/notify/settings'
import { settingsText as t } from '@/core/locales/ko'
import { showDate } from './date'

const STATE_TAG: Record<SlackStatusDto['state'], string> = {
  NOT_SET: 'tag tag--warn',
  NO_HISTORY: 'tag tag--quiet',
  CONNECTED: 'tag tag--ok',
  FAILING: 'tag tag--warn',
}

/** Incoming Webhook 만드는 법(Slack 안내 문서, 06-tech-choices 바깥 주소 허용 목록) — 브라우저가 새 창으로 연다 */
const SLACK_WEBHOOK_DOC = 'https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/'

/**
 * 관리자 설정 › 알림 · Slack 의 "Slack 연결"(screens.md, 03-flows 17 "Slack 연결 상태와 시험 발송", U6-3 (가)).
 * **Slack 주소** 칸(13-147, 리뷰 R-62) · 연결 상태 · 마지막 발송 · 시험 발송. 칸 · 시험 발송은 `notify` 수정 권한이 있을 때만.
 * 주소는 화면으로 오지 않는다 — 서버가 준 끝 네 자리만 보이고, 넣은 값은 저장한 뒤 칸에서 지운다. 서버 설정이 있으면 칸을 잠근다.
 */
export function SlackBox({ status: initial, editable }: { status: SlackStatusDto; editable: boolean }) {
  const id = useId()
  const [status, setStatus] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  // 저장된 주소가 있을 때 "바꾸기" 를 누르면 칸을 연다. 없으면 처음부터 열려 있다
  const [editing, setEditing] = useState(false)
  const [url, setUrl] = useState('')

  async function test() {
    setBusy(true)
    setDone('')
    setError('')
    const res = await fetch('/api/notifications/slack/test', { method: 'POST' })
    setBusy(false)
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? t.failed)
      return
    }
    setDone(t.slackTestDone)
  }

  /** 빈 값은 지우기(13-147). 돌아오는 것은 연결 상태뿐 — 주소는 없다 */
  async function save(value: string) {
    setBusy(true)
    setDone('')
    setError('')
    const res = await fetch('/api/notifications/slack/url', {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ url: value }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? t.failed)
      return
    }
    setStatus((await res.json()) as SlackStatusDto)
    setUrl('')
    setEditing(false)
    setDone(value.trim() ? t.slackUrlSaved : t.slackUrlCleared)
  }

  const showInput = editable && status.source !== 'ENV' && (status.source === 'NONE' || editing)

  return (
    <section className="slack-box" id="slack" aria-label={t.slackTitle}>
      <span className="slack-box__label">{t.slackTitle}</span>
      <div className="slack-box__body">
        <div className="slack-box__url">
          {showInput ? (
            <form className="slack-box__url-form" onSubmit={(e) => { e.preventDefault(); void save(url) }}>
              <label htmlFor={`${id}-url`}>{t.slackUrl}</label>
              <input
                id={`${id}-url`} type="password" autoComplete="off" spellCheck={false} value={url} required
                aria-describedby={`${id}-how`} onChange={(e) => setUrl(e.target.value)}
              />
              <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>{t.slackUrlSave}</button>
              {editing && (
                <button type="button" className="btn btn--sm" disabled={busy} onClick={() => { setEditing(false); setUrl('') }}>{t.cancel}</button>
              )}
            </form>
          ) : (
            <div className="slack-box__url-line">
              <span className="slack-box__url-name">{t.slackUrl}</span>
              {status.source === 'ENV' ? (
                <span className="tag tag--quiet">{t.slackUrlEnv}</span>
              ) : status.source === 'SETTING' && status.tail ? (
                <>
                  <span className="num">{t.slackUrlTail(status.tail)}</span>
                  {editable && (
                    <>
                      <button type="button" className="btn btn--sm" disabled={busy} onClick={() => { setEditing(true); setDone(''); setError('') }}>
                        {t.slackUrlChange}
                      </button>
                      <button type="button" className="btn btn--sm btn--danger" disabled={busy} onClick={() => void save('')}>{t.slackUrlClear}</button>
                    </>
                  )}
                </>
              ) : (
                <span className="form-help">{t.slackUrlNone}</span>
              )}
            </div>
          )}
          {status.source !== 'ENV' && editable && (
            <p id={`${id}-how`} className="form-help">
              {t.slackUrlHow}{' '}
              <a href={SLACK_WEBHOOK_DOC} target="_blank" rel="noopener noreferrer">
                {t.slackUrlDoc} ↗ <span className="sr-only">{t.newWindow}</span>
              </a>
            </p>
          )}
        </div>
        <div className="slack-box__line">
          <span className={STATE_TAG[status.state]}>{t.slackState[status.state]}</span>
          {status.lastSentAt && <span className="num form-help">{t.slackLast(showDate(status.lastSentAt))}</span>}
          {editable && (
            <button type="button" className="btn btn--sm slack-box__test" disabled={busy || status.state === 'NOT_SET'} onClick={test}>
              {t.slackTest}
            </button>
          )}
        </div>
        <p className="form-help">{t.slackHelp}</p>
        {done && <p className="field-done" role="status">{done}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </section>
  )
}
