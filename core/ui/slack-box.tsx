'use client'

import { useState } from 'react'
import type { SlackStatusDto } from '@/core/app/notify/settings'
import { settingsText as t } from '@/core/locales/ko'
import { showDate } from './date'

const STATE_TAG: Record<SlackStatusDto['state'], string> = {
  NOT_SET: 'tag tag--warn',
  NO_HISTORY: 'tag tag--quiet',
  CONNECTED: 'tag tag--ok',
  FAILING: 'tag tag--warn',
}

/**
 * 관리자 설정 › 알림 · Slack 의 "Slack 연결"(screens.md, 03-flows 17 "Slack 연결 상태와 시험 발송", U6-3 (가)).
 * 연결 상태 · 마지막 발송 · 시험 발송. 시험 발송은 `notify` 수정 권한이 있을 때만 보이고, 결과를 그 자리에 적는다.
 */
export function SlackBox({ status, editable }: { status: SlackStatusDto; editable: boolean }) {
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')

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

  return (
    <section className="slack-box" id="slack" aria-label={t.slackTitle}>
      <span className="slack-box__label">{t.slackTitle}</span>
      <div className="slack-box__body">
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
        {done && <p className="field-done">{done}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </section>
  )
}
