'use client'

import { Fragment, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { VisibilityValue } from '@/core/domain/auth/ctx'
import type { VisibilityRowDto } from '@/core/app/access/visibility'
import { VISIBILITY_GROUPS } from '@/core/domain/auth/visibility'
import { adminText as t } from '@/core/locales/ko'

/** 켜고 끄는 칸 하나 — 시안의 초록 스위치와 "보임 · 숨김". */
function Toggle({ on, label, disabled, onChange }: { on: boolean; label: string; disabled: boolean; onChange: (v: boolean) => void }) {
  return (
    <span className="vis-toggle">
      <button
        type="button" role="switch" aria-checked={on} aria-label={label} disabled={disabled}
        className={on ? 'vis-switch on' : 'vis-switch'} onClick={() => onChange(!on)}
      >
        <span className="vis-switch__knob" />
      </button>
      <span aria-hidden="true">{on ? t.shown : t.hidden}</span>
    </span>
  )
}

/**
 * 정보 공개 범위(시안 SuperAdminVisibility, 07-permissions "정보 공개 범위"). 묶음마다 줄 — 정보 · 일반 사용자 ·
 * 관리 책임자(맡은 객체에 한함) · 관리 권한이 있는 사람("항상 보임"). **바뀐 줄만 보낸다** — 다른 최고 관리자가 그 사이
 * 바꾼 줄을 덮지 않게. 개인정보 줄을 공개로 바꾸면 저장 전에 한 번 더 묻는다. 사람 · 대시보드 줄의 관리 책임자 칸은
 * "—" 다(05-questions X-7).
 */
export function VisibilityEditor({ rows }: { rows: VisibilityRowDto[] }) {
  const router = useRouter()
  const start = () => Object.fromEntries(rows.map((r) => [r.key, { general: r.general, manager: r.manager }]))
  const [vals, setVals] = useState<Record<string, VisibilityValue>>(start)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const now = (r: VisibilityRowDto) => vals[r.key] ?? { general: r.general, manager: r.manager }
  const isDirty = (r: VisibilityRowDto) => now(r).general !== r.general || (r.managed && now(r).manager !== r.manager)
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
      <section className="card vis-info">
        <h2>{t.visInfoTitle}</h2>
        <p>{t.visInfo}</p>
        <p className="form-help">{t.visInfoNote}</p>
      </section>

      <section className="card">
        <div className="table-scroll">
          <table className="admin__table vis-table">
            <thead>
              <tr>
                <th scope="col">{t.colInfo}</th>
                <th scope="col">{t.colGeneral}</th>
                <th scope="col">{t.colManager}<small>{t.colManagerHelp}</small></th>
                <th scope="col">{t.holders}<small>{t.colHoldersHelp}</small></th>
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
                          <Toggle
                            on={now(r).general} disabled={busy} label={`${r.label} — ${t.colGeneral}`}
                            onChange={(v) => set(r.key, { general: v })}
                          />
                        </td>
                        <td>
                          {r.managed ? (
                            <Toggle
                              on={now(r).manager} disabled={busy} label={`${r.label} — ${t.colManager}`}
                              onChange={(v) => set(r.key, { manager: v })}
                            />
                          ) : (
                            <span className="empty" title={t.noManager}>—</span>
                          )}
                        </td>
                        <td className="vis-always" title={t.alwaysTitle(r.areaLabel)}>{t.always}</td>
                      </tr>
                    ))}
                  </Fragment>
                )
              })}
            </tbody>
          </table>
        </div>
        <p className="form-help">{t.visFoot}</p>
      </section>

      <section className="card admin__save">
        {dirty.length > 0 && <p className="form-help">{t.visDirty(dirty.length)}</p>}
        <label className="admin__field">
          <span>{t.reason}</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder={t.reasonVisPlaceholder} maxLength={200} />
        </label>
        <p className="form-help">{t.visReasonHelp}</p>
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
