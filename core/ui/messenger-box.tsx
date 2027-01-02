'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { MessengerStatusDto } from '@/core/app/notify/settings'
import { MESSENGERS, MESSENGER_LABEL, type MessengerChoice, type MessengerKind } from '@/core/domain/notify/messenger'
import { messengerConfirmText as mc, settingsText as t } from '@/core/locales/ko'
import { sendWithConfirm, useConfirm, withConfirm, type ConfirmSpec } from './confirm-dialog'
import { showDate } from './date'
import { IntegrationTagView } from './integration-line'
import { SlackChannelRow } from './slack-channel'

/** 웹훅 주소 만드는 법(메신저 안내 문서, 06-tech-choices 바깥 주소 허용 목록) — 브라우저가 새 창으로 연다 */
const WEBHOOK_DOC: Record<MessengerKind, string> = {
  SLACK: 'https://docs.slack.dev/messaging/sending-messages-using-incoming-webhooks/',
  TEAMS: 'https://support.microsoft.com/en-us/workflows/send-messages-in-teams-using-incoming-webhooks',
  GOOGLE_CHAT: 'https://developers.google.com/workspace/chat/quickstart/webhooks',
}

/**
 * 관리자 설정 › 알림 · 메신저 의 "메신저 연결"(screens.md, 03-flows 17 "메신저 연결 상태와 테스트 발송", 03-decisions 13-281, 리뷰 R-234).
 * **메신저** 칸(Slack · Microsoft Teams · Google Chat · 사용 안 함) · **웹훅 주소** 칸(13-147, 리뷰 R-62) · 연결 상태 줄(13-278 외부 연동 줄 꼴) ·
 * **발송 채널**(Slack 만, 13-389 · 리뷰 R-326 — 저장하면 웹훅 주소 칸은 그리지 않는다) · 테스트 발송. 칸 · 테스트 발송은 `notify` 수정 권한이 있을 때만. 주소는 화면으로 오지 않는다 — 서버가 준 끝 네 자리만 보이고, 넣은 값은
 * 저장한 뒤 칸에서 지운다. 서버 설정이 있으면 두 칸을 잠근다.
 */
export function MessengerBox({ status: initial, editable }: { status: MessengerStatusDto; editable: boolean }) {
  const id = useId()
  const router = useRouter()
  const [status, setStatus] = useState(initial)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const [pick, setPick] = useState<MessengerChoice>(initial.messenger)
  // 저장된 주소가 있을 때 "변경" 을 누르면 칸을 연다. 없으면 처음부터 열려 있다
  const [editing, setEditing] = useState(false)
  const [url, setUrl] = useState('')

  const locked = status.source === 'ENV'
  const kind = status.messenger === 'NONE' ? null : status.messenger
  const product = kind ? MESSENGER_LABEL[kind] : null

  const { ask, dialog } = useConfirm()

  /** `confirm` 이 있으면 저장된 값이 삭제될 때 서버가 알린 영향 줄로 확인 창을 연다(confirm-0101, 리뷰 R-389). [취소]면 null */
  async function send(path: string, method: 'PUT' | 'POST', body?: unknown, confirm?: Omit<ConfirmSpec, 'lines'>): Promise<Response | null> {
    setBusy(true)
    setDone('')
    setError('')
    const res = await sendWithConfirm(
      (confirmed) => fetch(withConfirm(path, confirmed), {
        method,
        ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      }),
      (lines) => (confirm ? ask({ ...confirm, lines }) : Promise.resolve(false)),
    )
    setBusy(false)
    if (!res) return null
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? t.failed)
      return null
    }
    return res
  }

  async function saveMessenger() {
    const hadUrl = status.source === 'SETTING' || status.channel !== null
    const label = pick === 'NONE' ? t.messengerNone : MESSENGER_LABEL[pick]
    const res = await send('/api/notifications/messenger', 'PUT', { messenger: pick }, { title: mc.changeTitle(label), action: mc.change, danger: true })
    if (!res) return
    setStatus((await res.json()) as MessengerStatusDto)
    router.refresh()
    setEditing(false)
    setUrl('')
    setDone(hadUrl ? t.messengerSavedCleared : t.messengerSaved)
  }

  /** 빈 값은 지우기(13-147). 돌아오는 것은 연결 상태뿐 — 주소는 없다 */
  async function saveUrl(value: string) {
    const res = await send('/api/notifications/messenger/url', 'PUT', { url: value }, { title: mc.webhookTitle, action: mc.remove, danger: true })
    if (!res) return
    setStatus((await res.json()) as MessengerStatusDto)
    router.refresh()
    setUrl('')
    setEditing(false)
    setDone(value.trim() ? t.webhookUrlSaved : t.webhookUrlCleared)
  }

  async function test() {
    const res = await send('/api/notifications/messenger/test', 'POST')
    if (res && product) setDone(status.channel ? t.slackTestDone(status.channel.name) : t.messengerTestDone(product))
  }

  const showUrlInput = editable && !locked && kind !== null && (status.source === 'NONE' || editing)

  return (
    <section className="messenger-box" id="messenger" aria-label={t.messengerTitle}>
      {dialog}
      <span className="messenger-box__label">{t.messengerTitle}</span>
      <div className="messenger-box__body">
        <div className="messenger-box__pick">
          {editable && !locked ? (
            <form className="messenger-box__url-form" onSubmit={(e) => { e.preventDefault(); void saveMessenger() }}>
              <label htmlFor={`${id}-pick`}>{t.messenger}</label>
              <select id={`${id}-pick`} value={pick} onChange={(e) => setPick(e.target.value as MessengerChoice)}>
                {MESSENGERS.map((m) => <option key={m} value={m}>{MESSENGER_LABEL[m]}</option>)}
                <option value="NONE">{t.messengerNone}</option>
              </select>
              <button type="submit" className="btn btn--sm" disabled={busy || pick === status.messenger}>{t.messengerSave}</button>
            </form>
          ) : (
            <div className="messenger-box__url-line">
              <span className="messenger-box__url-name">{t.messenger}</span>
              <span>{product ?? t.messengerNone}</span>
              {locked && <span className="tag tag--quiet">{t.webhookUrlEnv}</span>}
            </div>
          )}
        </div>
        {kind && !status.channel && (
          <div className="messenger-box__url">
            {showUrlInput ? (
              <form className="messenger-box__url-form" onSubmit={(e) => { e.preventDefault(); void saveUrl(url) }}>
                <label htmlFor={`${id}-url`}>{t.webhookUrl}</label>
                <input
                  id={`${id}-url`} type="password" autoComplete="off" spellCheck={false} value={url} required
                  aria-describedby={`${id}-how`} onChange={(e) => setUrl(e.target.value)}
                />
                <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>{t.webhookUrlSave}</button>
                {editing && (
                  <button type="button" className="btn btn--sm" disabled={busy} onClick={() => { setEditing(false); setUrl('') }}>{t.cancel}</button>
                )}
              </form>
            ) : (
              <div className="messenger-box__url-line">
                <span className="messenger-box__url-name">{t.webhookUrl}</span>
                {locked ? (
                  <span className="tag tag--quiet">{t.webhookUrlEnv}</span>
                ) : status.source === 'SETTING' && status.tail ? (
                  <>
                    <span className="num">{t.webhookUrlTail(status.tail)}</span>
                    {editable && (
                      <>
                        <button type="button" className="btn btn--sm" disabled={busy} onClick={() => { setEditing(true); setDone(''); setError('') }}>
                          {t.webhookUrlChange}
                        </button>
                        <button type="button" className="btn btn--sm btn--danger" disabled={busy} onClick={() => void saveUrl('')}>{t.webhookUrlClear}</button>
                      </>
                    )}
                  </>
                ) : (
                  <span className="form-help">{t.webhookUrlNone}</span>
                )}
              </div>
            )}
            {!locked && editable && (
              <p id={`${id}-how`} className="form-help">
                {t.webhookHow[kind]}{' '}
                <a href={WEBHOOK_DOC[kind]} target="_blank" rel="noopener noreferrer">
                  {t.webhookDoc(MESSENGER_LABEL[kind])} ↗ <span className="sr-only">{t.newWindow}</span>
                </a>
              </p>
            )}
          </div>
        )}
        {kind === 'SLACK' && editable && (
          <SlackChannelRow status={status} onSaved={(next, message) => { setStatus(next); setEditing(false); setUrl(''); setError(''); setDone(message); router.refresh() }} />
        )}
        <div className="messenger-box__line">
          {product && <span>{product}</span>}
          {/* 태그 판정은 외부 연동 줄과 같은 한 곳(integrationTag — 리뷰 450) */}
          <IntegrationTagView
            status={{ key: 'messenger', state: status.state, lastOkAt: null, failDays: status.state === 'FAILING' ? status.failDays : 0 }}
            words={{ ...t.messengerState, failing: t.messengerFailing }}
          />
          {status.lastSentAt && <span className="num form-help">{t.messengerLast(showDate(status.lastSentAt))}</span>}
          {editable && kind && (
            <button
              type="button" className="btn btn--sm messenger-box__test"
              disabled={busy || status.state === 'NOT_SET' || status.state === 'OFF'} onClick={() => void test()}
            >
              {t.messengerTest}
            </button>
          )}
        </div>
        {done && <p className="field-done" role="status">{done}</p>}
        {error && <p className="field-error" role="alert">{error}</p>}
      </div>
    </section>
  )
}
