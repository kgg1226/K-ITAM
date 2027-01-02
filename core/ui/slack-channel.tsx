'use client'

import { useEffect, useId, useRef, useState } from 'react'
import type { MessengerStatusDto } from '@/core/app/notify/settings'
import type { SlackChannel } from '@/core/app/notify/slack'
import { messengerConfirmText as mc, settingsText as t } from '@/core/locales/ko'
import { sendWithConfirm, useConfirm, withConfirm } from './confirm-dialog'

const API = '/api/notifications/messenger/slack'
/** 앱 권한 추가 · 설치 · 채널 초대 순서(06-tech-choices 바깥 주소 허용 목록) — 브라우저가 새 창으로 연다 */
const APP_DOC = 'https://docs.slack.dev/app-management/quickstart-app-settings/'

/**
 * 메신저 연결의 "발송 채널"(screens core-settings, 03-flows 17, 03-decisions 13-389 · 리뷰 R-326) — 메신저가 Slack 일 때만.
 * 토큰 입력 → [채널 조회] → 채널 선택 → [저장]. 토큰은 저장하기 전까지 이 칸에만 있고, 저장 · 취소하면 비운다. 저장한 뒤에는 서버가 준
 * 끝 네 자리만 보인다. 단계가 바뀌면 초점을 새 칸으로 옮긴다.
 */
export function SlackChannelRow({ status, onSaved }: { status: MessengerStatusDto; onSaved: (next: MessengerStatusDto, message: string) => void }) {
  const id = useId()
  const [step, setStep] = useState<'VIEW' | 'TOKEN' | 'CHANNEL'>('VIEW')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [token, setToken] = useState('')
  const [channels, setChannels] = useState<SlackChannel[]>([])
  const [pick, setPick] = useState('')
  const { ask, dialog } = useConfirm()
  const focus = useRef<HTMLElement | null>(null)
  const moved = useRef(false)
  const at = (el: HTMLElement | null) => { focus.current = el }

  useEffect(() => {
    // 처음 그릴 때는 초점을 가져오지 않는다. 목록을 다시 읽어 빈 안내가 선택 칸으로 바뀔 때도 옮긴다
    if (moved.current) focus.current?.focus()
  }, [step, channels])

  function go(next: typeof step) {
    moved.current = true
    setStep(next)
  }

  function close() {
    setToken('')
    setChannels([])
    setError('')
    go('VIEW')
  }

  async function call(path: string, method: 'POST' | 'PUT' | 'DELETE', body?: unknown): Promise<Response | null> {
    setBusy(true)
    setError('')
    const res = await fetch(path, {
      method,
      ...(body === undefined ? {} : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
    }).catch(() => null)
    setBusy(false)
    if (res?.ok) return res
    const j = (await res?.json().catch(() => null)) as { message?: string } | null | undefined
    setError(j?.message ?? t.failed)
    return null
  }

  /** 새 토큰을 넣었으면 그 토큰으로, 아니면 저장된 토큰으로 묻는다 */
  const given = token.trim() ? { token: token.trim() } : {}

  async function load() {
    const res = await call(`${API}/channels`, 'POST', given)
    if (!res) return
    const list = ((await res.json()) as { channels: SlackChannel[] }).channels
    setChannels(list)
    setPick(list.find((c) => c.name === status.channel?.name)?.id ?? '')
    go('CHANNEL')
  }

  async function save() {
    const res = await call(API, 'PUT', { ...given, channelId: pick })
    if (!res) return
    const next = (await res.json()) as MessengerStatusDto
    close()
    onSaved(next, t.slackChannelSaved(next.channel?.name ?? ''))
  }

  // 토큰과 함께 삭제되고 발송 경로가 바뀐다 — 서버가 알린 영향 줄로 확인 창을 연다(confirm-0101, 리뷰 R-389)
  async function remove() {
    setBusy(true)
    setError('')
    const res = await sendWithConfirm(
      (confirmed) => fetch(withConfirm(API, confirmed), { method: 'DELETE' }),
      (lines) => ask({ title: mc.channelTitle(`#${status.channel?.name ?? ''}`), lines, action: mc.remove, danger: true }),
    ).catch(() => null)
    setBusy(false)
    if (res === null) return
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? t.failed)
      return
    }
    onSaved((await res.json()) as MessengerStatusDto, t.slackChannelCleared)
  }

  const cancel = <button type="button" className="btn btn--sm" disabled={busy} onClick={close}>{t.cancel}</button>

  return (
    <div className="messenger-box__url">
      {dialog}
      {step === 'TOKEN' && (
        <>
          <form className="messenger-box__url-form" onSubmit={(e) => { e.preventDefault(); void load() }}>
            <label htmlFor={`${id}-token`}>{t.slackToken}</label>
            <input
              ref={at} id={`${id}-token`} type="password" autoComplete="off" autoCapitalize="none" spellCheck={false} required
              value={token} aria-describedby={`${id}-token-how`} onChange={(e) => setToken(e.target.value)}
            />
            <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>{t.slackChannelLoad}</button>
            {cancel}
          </form>
          <p id={`${id}-token-how`} className="form-help">
            {t.slackTokenHow}{' '}
            <a href={APP_DOC} target="_blank" rel="noopener noreferrer">
              {t.webhookDoc('Slack')} ↗ <span className="sr-only">{t.newWindow}</span>
            </a>
          </p>
        </>
      )}
      {step === 'CHANNEL' && channels.length === 0 && (
        <div className="messenger-box__url-line">
          <span className="messenger-box__url-name">{t.slackChannel}</span>
          <span className="form-help">{t.slackChannelEmpty}</span>
          <button ref={at} type="button" className="btn btn--sm" disabled={busy} onClick={() => void load()}>{t.slackChannelReload}</button>
          {cancel}
        </div>
      )}
      {step === 'CHANNEL' && channels.length > 0 && (
        <>
          <form className="messenger-box__url-form" onSubmit={(e) => { e.preventDefault(); void save() }}>
            <label htmlFor={`${id}-channel`}>{t.slackChannel}</label>
            <select ref={at} id={`${id}-channel`} required value={pick} aria-describedby={`${id}-channel-how`} onChange={(e) => setPick(e.target.value)}>
              <option value="" disabled>{t.slackChannelPick}</option>
              {channels.map((c) => <option key={c.id} value={c.id}>{t.slackChannelOption(c.name, c.isPrivate)}</option>)}
            </select>
            <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>{t.slackChannelSave}</button>
            {cancel}
          </form>
          <p id={`${id}-channel-how`} className="form-help">
            {t.slackChannelHow}
            {status.source === 'SETTING' && ` ${t.slackChannelReplaces}`}
            {status.source === 'ENV' && ` ${t.slackChannelEnv}`}
          </p>
        </>
      )}
      {step === 'VIEW' && (
        <>
          <div className="messenger-box__url-line">
            <span className="messenger-box__url-name">{t.slackChannel}</span>
            {status.channel ? (
              <>
                <span>{`#${status.channel.name}`}</span>
                <button ref={at} type="button" className="btn btn--sm" disabled={busy} aria-label={t.slackChannelChangeOf} onClick={() => void load()}>
                  {t.webhookUrlChange}
                </button>
                <button type="button" className="btn btn--sm btn--danger" disabled={busy} aria-label={t.slackChannelClearOf} onClick={() => void remove()}>
                  {t.webhookUrlClear}
                </button>
              </>
            ) : (
              <>
                <span className="form-help">{status.source === 'NONE' ? t.slackChannelNone : t.slackChannelByWebhook}</span>
                <button ref={at} type="button" className="btn btn--sm" disabled={busy || !status.canSeal} onClick={() => { setError(''); go('TOKEN') }}>
                  {t.slackChannelPick}
                </button>
              </>
            )}
          </div>
          {status.channel && (
            <div className="messenger-box__url-line">
              <span className="messenger-box__url-name">{t.slackToken}</span>
              <span className="num">{t.webhookUrlTail(status.channel.tokenTail)}</span>
              <button type="button" className="btn btn--sm" disabled={busy || !status.canSeal} aria-label={t.slackTokenChangeOf} onClick={() => { setError(''); go('TOKEN') }}>
                {t.webhookUrlChange}
              </button>
            </div>
          )}
          {!status.canSeal && <p className="form-help">{t.slackNoSeal}</p>}
        </>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}
