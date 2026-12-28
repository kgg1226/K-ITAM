'use client'

import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { ReceiverRowDto } from '@/core/app/notify/inbox'
import { common, inboxText as it, settingsText as t } from '@/core/locales/ko'
import { Switch } from './switch'

/**
 * 관리자 설정 › 알림 · 메신저 의 "알림 수신 계정"(screens.md, 정본 Ex15, 03-flows 17).
 * 줄마다 받는 계정(칩 + "변경" 체크 목록) · 메신저 발송 스위치를 고친 뒤 **아래 "저장" 한 번**에 모두 저장한다
 * (03-decisions ⑩ S-13 — 한 트랜잭션). `messengerBox`(메신저 연결)는 표와 저장 막대 사이에 선다(정본 Ex15 의 순서).
 * `notify` 조회만 가능하면(`editable` 거짓) 정해진 계정 · 메신저 발송을 글로만 보인다.
 */
export function ReceiverTable({ rows, editable, messengerBox = null }: { rows: ReceiverRowDto[]; editable: boolean; messengerBox?: ReactNode }) {
  // 저장 결과 글은 여기 둔다 — 저장 뒤 고치던 상태(EditForm)는 새 값으로 다시 시작하지만 "저장했습니다" 는 남아야 한다
  const [done, setDone] = useState('')
  if (!editable) {
    return (
      <section className="receivers" id="receivers">
        <h2 className="settings__sub">{t.receiversTitle}</h2>
        <div className="table-scroll">
          <table className="receivers__table">
            <Head />
            <tbody>
              {rows.map((r) => (
                <tr key={r.kind}>
                  <th scope="row">{common.notifyKind[r.kind]}</th>
                  <td>
                    {r.receivers.length === 0 ? (
                      <span className="form-help">{it.fallbackNow}</span>
                    ) : (
                      r.receivers.map((x) => <span key={x.userId} className="tag tag--quiet">{x.label}</span>)
                    )}
                    {r.managerFirst && <p className="form-help receivers__note">{t.managerFirst}</p>}
                  </td>
                  <td>{r.slack ? t.slackSendOn : t.slackSendOff}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {messengerBox}
        <p className="form-help">{t.receiversHelp}</p>
      </section>
    )
  }
  // 저장 뒤 서버가 새 줄을 내려주면 고치던 상태를 새 값으로 다시 시작한다
  const stamp = rows.map((r) => `${r.kind}:${r.slack ? 1 : 0}:${[...r.receiverIds].sort().join(',')}`).join('|')
  return <EditForm key={stamp} rows={rows} messengerBox={messengerBox} done={done} setDone={setDone} />
}

function Head() {
  return (
    <thead>
      <tr>
        <th scope="col">{t.colKind}</th>
        <th scope="col">{t.colReceivers}</th>
        <th scope="col">{t.colSlack}</th>
      </tr>
    </thead>
  )
}

const sameIds = (a: readonly string[], b: readonly string[]) => [...a].sort().join() === [...b].sort().join()

function EditForm({ rows, messengerBox, done, setDone }: {
  rows: ReceiverRowDto[]
  messengerBox: ReactNode
  done: string
  setDone: (s: string) => void
}) {
  const router = useRouter()
  const [picked, setPicked] = useState<Record<string, string[]>>(() => Object.fromEntries(rows.map((r) => [r.kind, r.receiverIds])))
  const [slack, setSlack] = useState<Record<string, boolean>>(() => Object.fromEntries(rows.map((r) => [r.kind, r.slack])))
  const [open, setOpen] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const receiverChanges = rows.filter((r) => !sameIds(picked[r.kind] ?? [], r.receiverIds))
  const slackChanges = rows.filter((r) => slack[r.kind] !== r.slack)
  const dirty = receiverChanges.length + slackChanges.length

  function toggle(kind: string, userId: string) {
    setDone('')
    setPicked((prev) => {
      const now = prev[kind] ?? []
      return { ...prev, [kind]: now.includes(userId) ? now.filter((x) => x !== userId) : [...now, userId] }
    })
  }

  function reset() {
    setDone('')
    setPicked(Object.fromEntries(rows.map((r) => [r.kind, r.receiverIds])))
    setSlack(Object.fromEntries(rows.map((r) => [r.kind, r.slack])))
    setOpen(null)
    setError('')
  }

  async function save() {
    setBusy(true)
    setError('')
    setDone('')
    const res = await fetch('/api/notifications/settings', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        receivers: receiverChanges.map((r) => ({ kind: r.kind, userIds: picked[r.kind] ?? [] })),
        slack: slackChanges.map((r) => ({ kind: r.kind, slack: slack[r.kind] ?? false })),
      }),
    })
    setBusy(false)
    if (!res.ok) {
      // 한 종류라도 막히면 아무것도 바뀌지 않는다 — 고친 것은 화면에 그대로 둔다
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? it.failed)
      return
    }
    setDone(it.saved)
    router.refresh()
  }

  return (
    <section className="receivers" id="receivers">
      <h2 className="settings__sub">{t.receiversTitle}</h2>
      <div className="table-scroll">
        <table className="receivers__table">
          <Head />
          <tbody>
            {rows.map((r) => (
              <Row
                key={r.kind}
                row={r}
                picked={picked[r.kind] ?? []}
                slack={slack[r.kind] ?? false}
                open={open === r.kind}
                disabled={busy}
                onOpen={() => setOpen((o) => (o === r.kind ? null : r.kind))}
                onPick={(id) => toggle(r.kind, id)}
                onSlack={(v) => {
                  setDone('')
                  setSlack((prev) => ({ ...prev, [r.kind]: v }))
                }}
              />
            ))}
          </tbody>
        </table>
      </div>
      {messengerBox}
      <p className="form-help">{t.receiversHelp}</p>

      {/* 저장 막대(정본 Ex15) — 건수는 늘 같은 자리의 상태 영역에 적어 화면 읽기 프로그램이 바뀔 때마다 읽는다 */}
      <div className="receivers__bar">
        <p className="receivers__dirty" role="status">{dirty > 0 ? t.unsaved(dirty) : done}</p>
        <button type="button" className="btn" disabled={busy || dirty === 0} onClick={reset}>{t.cancel}</button>
        <button type="button" className="btn btn--primary" disabled={busy || dirty === 0} onClick={save}>{t.save}</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <LeaveGuard dirty={busy ? 0 : dirty} />
    </section>
  )
}

function Row({ row, picked, slack, open, disabled, onOpen, onPick, onSlack }: {
  row: ReceiverRowDto
  picked: string[]
  slack: boolean
  open: boolean
  disabled: boolean
  onOpen: () => void
  onPick: (userId: string) => void
  onSlack: (next: boolean) => void
}) {
  const panelId = useId()
  const kindLabel = common.notifyKind[row.kind]
  // 칩의 이름 — 후보에 없는 지금 계정(권한이 빠진 사람)도 이름을 잃지 않게 둘을 합친다
  const names = new Map([...row.receivers, ...row.candidates].map((c) => [c.userId, c.label]))
  const changed = !sameIds(picked, row.receiverIds) || slack !== row.slack

  return (
    <tr className={changed ? 'receivers__row--dirty' : undefined}>
      <th scope="row">{kindLabel}</th>
      <td>
        <div className="receivers__chips">
          {picked.length === 0 ? (
            <span className="form-help">{it.fallbackNow}</span>
          ) : (
            picked.map((id) => <span key={id} className="tag tag--quiet">{names.get(id) ?? id}</span>)
          )}
          <button
            type="button" className="btn btn--sm" aria-expanded={open} aria-controls={panelId}
            aria-label={t.changeOf(kindLabel)} disabled={disabled} onClick={onOpen}
          >
            {t.change}
          </button>
        </div>
        {/* 할당 · 해제 요청은 관리 책임자가 먼저 받는다(U6-2) — 그림의 "소프트웨어별 관리 책임자" 자리 */}
        {row.managerFirst && <p className="form-help receivers__note">{t.managerFirst}</p>}
        {open && (
          <fieldset id={panelId} className="receivers__pick">
            <legend className="sr-only">{t.changeOf(kindLabel)}</legend>
            <p className="form-help">{t.need(row.need)}</p>
            {row.candidates.length === 0 ? (
              <span className="empty">{it.noCandidate}</span>
            ) : (
              <div className="receivers__people">
                {row.candidates.map((c) => (
                  <label key={c.userId} className="inline-check">
                    <input
                      type="checkbox" aria-label={`${kindLabel} ${c.label}`} disabled={disabled}
                      checked={picked.includes(c.userId)} onChange={() => onPick(c.userId)}
                    />
                    {c.label}
                  </label>
                ))}
              </div>
            )}
            <p className="form-help">{it.fallback}</p>
          </fieldset>
        )}
      </td>
      <td>
        <Switch on={slack} label={t.slackOn(kindLabel)} disabled={disabled} onChange={onSlack} />
      </td>
    </tr>
  )
}

/**
 * 저장하지 않고 떠나려 하면 묻는다(screens "관리자 설정 › 알림 · 메신저", S-13, 정본 Ex15).
 * - 이 앱 안의 링크를 누르면 — 이동을 멈추고 확인 창("계속 수정" · "저장하지 않고 이동")을 연다. 고른 링크로는 확인 뒤에 간다
 * - 새로 고침 · 창 닫기 · 바깥 주소 — 브라우저가 묻는다(`beforeunload`, 글은 브라우저가 정한다)
 * 확인 창은 네이티브 `<dialog>` 를 `showModal()` 로 연다 — 포커스 가두기 · Esc · 배경 막기를 브라우저가 한다(Modern Web Guidance `dialog`).
 */
function LeaveGuard({ dirty }: { dirty: number }) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const [to, setTo] = useState<string | null>(null)
  const titleId = useId()
  const bodyId = useId()

  useEffect(() => {
    if (dirty === 0) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    // 문서 맨 위에서 캡처 단계로 먼저 받는다 — 링크 조각(next/link)의 이동이 시작되기 전에 멈추려고
    const onClick = (e: MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      const a = e.target instanceof Element ? e.target.closest('a[href]') : null
      if (!(a instanceof HTMLAnchorElement)) return
      if ((a.target && a.target !== '_self') || a.hasAttribute('download')) return
      const url = new URL(a.href, window.location.href)
      if (url.origin !== window.location.origin) return // 바깥 주소는 beforeunload 가 묻는다
      if (url.pathname === window.location.pathname && url.search === window.location.search) return // 같은 화면 안 이동
      e.preventDefault()
      e.stopPropagation()
      setTo(url.pathname + url.search + url.hash)
      ref.current?.showModal()
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    document.addEventListener('click', onClick, true)
    return () => {
      window.removeEventListener('beforeunload', onBeforeUnload)
      document.removeEventListener('click', onClick, true)
    }
  }, [dirty])

  function onClose() {
    const dialog = ref.current
    if (!dialog) return
    // Esc 는 값을 남기지 않고, 브라우저마다 지난 값을 지우는지가 달라 읽은 뒤 비운다(Modern Web Guidance `dialog`)
    const choice = dialog.returnValue
    dialog.returnValue = ''
    if (choice === 'leave' && to) router.push(to)
  }

  return (
    <dialog ref={ref} className="confirm-dialog" aria-labelledby={titleId} aria-describedby={bodyId} onClose={onClose}>
      {/* 1단계 제목은 화면 머리(page-head.tsx) 한 곳에만 둔다(tests/arch/day.test.ts) — 확인 창 제목은 h2 */}
      <h2 id={titleId} className="confirm-dialog__title">{t.leaveTitle}</h2>
      <p id={bodyId} className="confirm-dialog__body">{t.leaveBody(dirty)}</p>
      <form method="dialog" className="confirm-dialog__actions">
        {/* 안전한 쪽에 처음 포커스(Modern Web Guidance `dialog` — 파괴적 확인은 취소 쪽에 autofocus) */}
        <button type="submit" value="stay" className="btn" autoFocus>{t.leaveStay}</button>
        <button type="submit" value="leave" className="btn btn--danger">{t.leaveGo}</button>
      </form>
    </dialog>
  )
}
