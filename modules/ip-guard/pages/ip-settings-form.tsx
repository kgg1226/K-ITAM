'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { showDate } from '@/core/ui/date'
import type { IpGuardDto } from '../dto'
import { ko } from '../locales/ko'
import { sendWithConfirm, useConfirm, withConfirm, type ConfirmSpec } from '@/core/ui/confirm-dialog'

/**
 * 켜기·끄기·확인과 허용 목록 편집. 저장할 때마다 서버가 "현재 IP 가 바뀐 목록에 있는가" 를
 * 다시 본다 — 여기서 미리 막는 것은 안내일 뿐이고 판단은 서버가 한다(03-flows 2).
 */
export function IpGuardEditor({
  dto, canManage, canAdd,
}: {
  dto: IpGuardDto
  /** 켜기 · 끄기 · 확인 · 지우기 — 최고 관리자 전용(03-decisions 8-1). */
  canManage: boolean
  /** 허용 IP 추가 — 접속 보안 수정. */
  canAdd: boolean
}) {
  const router = useRouter()
  const [cidr, setCidr] = useState(dto.suggestedCidr ?? '')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const { ask, dialog } = useConfirm()

  /** `confirm` 이 있으면 서버가 영향을 알릴 때 확인 창을 연다(confirm-0101, 리뷰 R-389) */
  async function send(key: string, url: string, method: string, body?: unknown, confirm?: Omit<ConfirmSpec, 'lines'>) {
    setBusy(key); setError('')
    const res = await sendWithConfirm(
      (confirmed) => fetch(withConfirm(url, confirmed), {
        method,
        headers: body ? { 'Content-Type': 'application/json' } : undefined,
        body: body ? JSON.stringify(body) : undefined,
      }),
      (lines) => (confirm ? ask({ ...confirm, lines }) : Promise.resolve(false)),
    )
    if (!res) { setBusy(''); return false }
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy('')
      return false
    }
    // 서버 왕복이 끝난 뒤에 풀어 준다. 먼저 풀면 눌리지 않은 것처럼 보인다.
    await router.refresh()
    setBusy('')
    return true
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    if (await send('add', '/api/ip-guard/allow', 'POST', { cidr, note: note || null })) {
      setCidr(''); setNote('')
    }
  }

  const on = dto.state !== 'OFF'

  return (
    <div className="ip-guard__body">
      {dialog}
      <div className="ip-guard__status card">
        <p className="ip-guard__state">
          <span className={`ip-guard__pill ip-guard__pill--${dto.state.toLowerCase()}`}>{ko.ipState[dto.state]}</span>
          {dto.state === 'ON' && dto.confirmedAt && <span className="form-help">{ko.ipConfirmedAt(showDate(dto.confirmedAt))}</span>}
        </p>
        <p className={dto.currentIp && !dto.currentIpAllowed ? 'ip-guard__current ip-guard__current--out' : 'ip-guard__current'}>
          {dto.currentIp ? ko.ipCurrent(dto.currentIp) : ko.ipCurrentUnknown}
          {dto.currentIp && !dto.currentIpAllowed && <> — {ko.ipCurrentOutside}</>}
        </p>
        {canManage && <div className="ip-guard__toggle">
          {on ? (
            <button type="button" className="btn" disabled={busy !== ''}
              onClick={() => send('off', '/api/ip-guard/setting', 'PATCH', { enabled: false, version: dto.version })}>
              {ko.ipTurnOff}
            </button>
          ) : (
            <button type="button" className="btn btn--primary" disabled={busy !== '' || !dto.currentIpAllowed}
              onClick={() => send('on', '/api/ip-guard/setting', 'PATCH', { enabled: true, version: dto.version })}>
              {ko.ipTurnOn}
            </button>
          )}
        </div>}
      </div>

      {dto.state === 'PENDING' && dto.pendingUntil && (
        <div className="band band--wait" role="status">
          <div>
            <b>{ko.ipPending(showDate(dto.pendingUntil))}</b>
            <p>{ko.ipPendingHelp}</p>
          </div>
          {canManage && (
            <button type="button" className="btn btn--primary" disabled={busy !== ''}
              onClick={() => send('confirm', '/api/ip-guard/setting', 'POST', { version: dto.version })}>
              {ko.ipConfirm}
            </button>
          )}
        </div>
      )}

      {error && <p className="field-error" role="alert">{error}</p>}

      {canAdd && <form className="ip-guard__add" onSubmit={add}>
        <label>
          <span>{ko.ipColCidr}</span>
          <input className="ip-guard__add-field" value={cidr} onChange={(e) => setCidr(e.target.value)} placeholder="203.0.113.0/24" required inputMode="decimal" />
        </label>
        <label>
          <span>{ko.ipColNote}</span>
          <input className="ip-guard__add-field" value={note} onChange={(e) => setNote(e.target.value)} placeholder={ko.ipNotePlaceholder} maxLength={60} />
        </label>
        <button type="submit" className="btn btn--primary" disabled={busy !== '' || cidr.trim() === ''}>{ko.add}</button>
      </form>}

      {dto.entries.length === 0 ? (
        <p className="empty">{ko.ipEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="ip-guard__list">
            <thead>
              <tr>
                <th>{ko.ipColCidr}</th>
                <th>{ko.ipColNote}</th>
                <th>{ko.ipColBy}</th>
                <th>{ko.ipColAt}</th>
                {canManage && <th className="ip-guard__act">{ko.actions}</th>}
              </tr>
            </thead>
            <tbody>
              {dto.entries.map((e) => (
                <tr key={e.id}>
                  <td className="num">{e.cidr}</td>
                  <td>{e.note ?? '—'}</td>
                  <td>{e.createdBy ?? '—'}</td>
                  <td className="num">{showDate(e.createdAt)}</td>
                  {canManage && (
                    <td className="ip-guard__act">
                      <button type="button" className="btn btn--sm btn--danger" disabled={busy !== ''}
                        onClick={() => send(`del:${e.id}`, `/api/ip-guard/allow/${e.id}`, 'DELETE', undefined, { title: ko.allowDeleteTitle(e.cidr), action: ko.remove, danger: true })}>
                        {ko.remove}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
