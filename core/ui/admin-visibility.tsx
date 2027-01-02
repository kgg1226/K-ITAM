'use client'

import { Fragment, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { VisibilityValue } from '@/core/domain/auth/ctx'
import type { VisibilityRowDto } from '@/core/app/access/visibility'
import { VISIBILITY_GROUPS } from '@/core/domain/auth/visibility'
import { adminText as t, settingsText } from '@/core/locales/ko'
import { Switch } from './switch'
import { LeaveGuard } from './leave-guard'

/** 켜고 끄는 칸 하나 — 시안의 초록 스위치와 "보임 · 숨김". 스위치 모양은 `core/ui/switch.tsx` 하나다. */
function Toggle({ on, label, disabled, onChange }: { on: boolean; label: string; disabled: boolean; onChange: (v: boolean) => void }) {
  return <Switch on={on} label={label} text={on ? t.shown : t.hidden} disabled={disabled} onChange={onChange} />
}

/** 그 줄의 저장값 — `reader` 는 그 칸이 스위치인 줄만 보낸다 */
const valueOf = (r: VisibilityRowDto): VisibilityValue => ({
  general: r.general, manager: r.manager, ...(r.reader === null ? {} : { reader: r.reader }),
})

/**
 * 정보 공개 범위(시안 SuperAdminVisibility, 07-permissions "정보 공개 범위"). 묶음마다 줄 — 정보 · 일반 사용자 ·
 * 관리 책임자(맡은 객체에 한함) · 관리 권한이 있는 사람("항상 보임"). **바뀐 줄만 보낸다** — 다른 최고 관리자가 그 사이
 * 바꾼 줄을 덮지 않게. 개인정보 줄을 공개로 바꾸면 저장 전에 한 번 더 묻는다. 사람 · 대시보드 줄의 관리 책임자 칸은
 * "—" 다(05-questions X-7). 조회 권한이 있는 사람에게도 숨길 수 있는 줄(`reader` 가 null 이 아님)은 마지막 칸이 스위치이고
 * 앞의 두 칸이 "—" 다(07-permissions "조회 권한이 있는 사람에게도 숨기는 정보").
 */
export function VisibilityEditor({ rows }: { rows: VisibilityRowDto[] }) {
  const router = useRouter()
  const start = () => Object.fromEntries(rows.map((r) => [r.key, valueOf(r)]))
  const [vals, setVals] = useState<Record<string, VisibilityValue>>(start)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const now = (r: VisibilityRowDto) => vals[r.key] ?? valueOf(r)
  const isDirty = (r: VisibilityRowDto) => r.reader === null
    ? now(r).general !== r.general || (r.managed && now(r).manager !== r.manager)
    : now(r).reader !== r.reader
  const dirty = rows.filter(isDirty)

  function set(key: string, part: Partial<VisibilityValue>) {
    setDone(false)
    setVals((v) => ({ ...v, [key]: { ...v[key]!, ...part } }))
  }

  async function save() {
    const opening = dirty.filter((r) => r.pii && ((now(r).general && !r.general) || (r.managed && now(r).manager && !r.manager)))
    if (opening.length > 0 && !window.confirm(t.piiConfirm(opening.map((r) => r.label).join(', ')))) return
    setBusy(true)
    setError('')
    const res = await fetch('/api/admin/visibility', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        changes: Object.fromEntries(dirty.map((r) => [r.key, now(r)])),
        reason,
        confirmPii: opening.length > 0,
      }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = (await res.json().catch(() => null)) as { message?: string } | null
      setError(j?.message ?? t.failed)
      return
    }
    setReason('')
    setDone(true)
    router.refresh()
  }

  function cancel() {
    setVals(start())
    setReason('')
    setError('')
    setDone(false)
  }

  return (
    <div className="admin__editor vis">
      {/* 저장하지 않은 변경(rulebook 04-ui "저장하지 않은 입력", 리뷰 R-407) — 스위치는 값으로 비교한다 */}
      <LeaveGuard active={!busy && !done && dirty.length > 0} body={settingsText.leaveEdit} />
      <section className="card">
        <div className="table-scroll">
          <table className="admin__table vis-table">
            <thead>
              <tr>
                {/* 정의 · 안내 문단 대신 열 머리 `title`(03-decisions 13-264 · 리뷰 R-206) */}
                <th scope="col" title={`${t.visInfo} ${t.visInfoNote}`}>{t.colInfo}</th>
                <th scope="col">{t.colGeneral}</th>
                <th scope="col">{t.colManager}<small>{t.colManagerHelp}</small></th>
                <th scope="col" title={t.visFoot}>{t.holders}<small>{t.colHoldersHelp}</small></th>
              </tr>
            </thead>
            <tbody>
              {VISIBILITY_GROUPS.map((g) => {
                const inGroup = rows.filter((r) => r.group === g)
                if (inGroup.length === 0) return null
                return (
                  <Fragment key={g}>
                    <tr className="vis-group"><th colSpan={4} scope="colgroup">{g}</th></tr>
                    {inGroup.map((r) => (
                      <tr key={r.key} className={isDirty(r) ? 'admin__dirty' : undefined} data-key={r.key}>
                        <th scope="row">
                          {r.label}
                          {r.pii && <span className="tag tag--pii">{t.pii}</span>}
                          {r.description && <span className="vis-desc">{r.description}</span>}
                        </th>
                        <td>
                          {r.reader === null ? (
                            <Toggle
                              on={now(r).general} disabled={busy} label={`${r.label} — ${t.colGeneral}`}
                              onChange={(v) => set(r.key, { general: v })}
                            />
                          ) : (
                            <span className="empty" title={t.readersOnly(r.areaLabel)}>—</span>
                          )}
                        </td>
                        <td>
                          {r.managed ? (
                            <Toggle
                              on={now(r).manager} disabled={busy} label={`${r.label} — ${t.colManager}`}
                              onChange={(v) => set(r.key, { manager: v })}
                            />
                          ) : (
                            <span className="empty" title={r.reader === null ? t.noManager : t.readersOnly(r.areaLabel)}>—</span>
                          )}
                        </td>
                        {r.reader === null ? (
                          <td className="vis-always" title={t.alwaysTitle(r.areaLabel)}>{t.always}</td>
                        ) : (
                          <td>
                            <Toggle
                              on={now(r).reader !== false} disabled={busy} label={`${r.label} — ${t.holders}`}
                              onChange={(v) => set(r.key, { reader: v })}
                            />
                          </td>
                        )}
                      </tr>
                    ))}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="card admin__save">
        {dirty.length > 0 && <p className="form-help">{t.visDirty(dirty.length)}</p>}
        <label className="admin__field">
          <span>{t.reason} <small className="admin__field-tail">{t.reasonKeep}</small></span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonVisPlaceholder} maxLength={200} aria-required="true" />
        </label>
        {error && <p className="field-error" role="alert">{error}</p>}
        {done && <p className="field-done" role="status">{t.saved}</p>}
        <div className="admin__actions">
          <button type="button" className="btn" disabled={busy} onClick={cancel}>{t.cancel}</button>{' '}
          <button
            type="button" className="btn btn--primary" disabled={busy || dirty.length === 0 || reason.trim() === ''}
            onClick={save}
          >
            {t.save}
          </button>
        </div>
      </section>
    </div>
  )
}
