'use client'

import { useId, useState, type ReactNode } from 'react'
import { useRouter } from 'next/navigation'
import type { ReceiverRowDto } from '@/core/app/notify/inbox'
import { common, inboxText as it, settingsText as t } from '@/core/locales/ko'
import { LeaveGuard } from './leave-guard'
import { Switch } from './switch'

/**
 * 관리자 설정 › 알림 · 메신저 의 "알림 수신 계정"(screens core-settings "받는 계정", 정본 Ex15, 03-flows 17).
 * 줄마다 받는 계정(칩 + "변경" 체크 목록) · 메신저 발송 스위치를 고친 뒤 **아래 "저장" 한 번**에 모두 저장한다
 * (03-decisions ⑩ S-13 — 한 트랜잭션). **메신저 발송은 이 표에서만 변경한다**(13-391 · 리뷰 R-333) — 17종, 수신 계정이 고정된
 * 5종은 구분선 뒤 맨 아래에 두고 받는 계정 칸에 "최고 관리자 전원" 만 보인다. 이상 행위 3종의 스위치는 켠 채로 잠근다(13-311).
 * 받는 계정의 선택 기준 · 적용 시점 설명은 카드 제목의 title, 관리 책임자가 먼저 받는다는 설명은 종류 이름의 title 에 둔다(13-391).
 * `messengerBox`(메신저 연결)는 표와 저장 막대 사이에 선다(정본 Ex15 의 순서).
 * `notify` 조회만 가능하면(`editable` 거짓) 정해진 계정 · 메신저 발송을 글로만 보인다.
 */
export function ReceiverTable({ rows, editable, messengerBox = null }: { rows: ReceiverRowDto[]; editable: boolean; messengerBox?: ReactNode }) {
  // 저장 결과 글은 여기 둔다 — 저장 뒤 고치던 상태(EditForm)는 새 값으로 다시 시작하지만 "저장했습니다" 는 남아야 한다
  const [done, setDone] = useState('')
  if (!editable) {
    return (
      <section className="receivers" id="receivers">
        <Title />
        <div className="table-scroll">
          <table className="receivers__table" aria-describedby="receivers-help">
            <Head />
            {[rows.filter((r) => !r.fixed), rows.filter((r) => r.fixed)].map((part, i) => part.length > 0 && (
              <tbody key={i} className={i === 1 ? 'receivers__fixed' : undefined}>
                {part.map((r) => (
                  <tr key={r.kind}>
                    <KindCell row={r} />
                    <td>
                      {r.fixed ? (
                        <span className="form-help">{t.fixedReceivers}</span>
                      ) : r.receivers.length === 0 ? (
                        <span className="form-help">{it.fallbackNow}</span>
                      ) : (
                        r.receivers.map((x) => <span key={x.userId} className="tag tag--quiet">{x.label}</span>)
                      )}
                    </td>
                    <td>{r.slack ? t.slackSendOn : t.slackSendOff}</td>
                  </tr>
                ))}
              </tbody>
            ))}
          </table>
        </div>
        {messengerBox}
      </section>
    )
  }
  // 저장 뒤 서버가 새 줄을 내려주면 고치던 상태를 새 값으로 다시 시작한다
  const stamp = rows.map((r) => `${r.kind}:${r.slack ? 1 : 0}:${[...r.receiverIds].sort().join(',')}`).join('|')
  return <EditForm key={stamp} rows={rows} messengerBox={messengerBox} done={done} setDone={setDone} />
}

/** 카드 제목 — 받는 계정의 선택 기준 · 적용 시점 설명은 표 아래 문장이 아니라 제목의 title(13-391, design-system "화면 글") */
function Title() {
  return (
    <>
      <h2 className="settings__sub" title={t.receiversHelp}>{t.receiversTitle}</h2>
      {/* title 은 스크린 리더 · 터치에서 읽히지 않을 수 있어 같은 글을 표의 설명으로도 연결한다(13-391) */}
      <p id="receivers-help" className="sr-only">{t.receiversHelp}</p>
    </>
  )
}

/** 종류 이름 칸 — 할당 · 해제 요청은 관리 책임자가 먼저 받는다는 설명을 title 에(13-391, 05-questions U6-2) */
function KindCell({ row }: { row: ReceiverRowDto }) {
  return <th scope="row" title={row.managerFirst ? t.managerFirst : undefined}>{common.notifyKind[row.kind]}</th>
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
      <Title />
      <div className="table-scroll">
        <table className="receivers__table" aria-describedby="receivers-help">
          <Head />
          {[rows.filter((r) => !r.fixed), rows.filter((r) => r.fixed)].map((part, i) => part.length > 0 && (
          <tbody key={i} className={i === 1 ? 'receivers__fixed' : undefined}>
            {part.map((r) => (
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
          ))}
        </table>
      </div>
      {messengerBox}

      {/* 저장 막대(정본 Ex15) — 건수는 늘 같은 자리의 상태 영역에 적어 화면 읽기 프로그램이 바뀔 때마다 읽는다 */}
      <div className="receivers__bar">
        <p className="receivers__dirty" role="status">{dirty > 0 ? t.unsaved(dirty) : done}</p>
        <button type="button" className="btn" disabled={busy || dirty === 0} onClick={reset}>{t.cancel}</button>
        <button type="button" className="btn btn--primary" disabled={busy || dirty === 0} onClick={save}>{t.save}</button>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      <LeaveGuard active={!busy && dirty > 0} body={t.leaveBody(dirty)} />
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
      <KindCell row={row} />
      <td>
        {row.fixed ? <span className="form-help">{t.fixedReceivers}</span> : (<>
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
        </>)}
      </td>
      <td>
        {/* 이상 행위 3종은 켠 채로 잠근다(13-311) — 서버도 변경을 거절한다 */}
        <Switch on={slack} label={t.slackOn(kindLabel)} disabled={disabled || row.slackLocked} onChange={onSlack} />
      </td>
    </tr>
  )
}
