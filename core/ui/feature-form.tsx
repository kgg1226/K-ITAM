'use client'

// 관리자 설정 › 기능(screens "관리자 설정" 기능 줄, 03-decisions 13-341 · 13-345 · 리뷰 R-287, 기준 그림 feature-toggle-1222).
// 체크박스를 누르면 바로 바뀌지 않고 확인 창이 열린다 — 끌 때는 사라지는 것의 숫자 줄 · 보관 안내 줄 · 변경 사유, 켤 때는 변경 사유만.
// 창은 네이티브 dialog(showModal) — 다른 설정의 끄기 창(13-241 틀)과 같은 꼴이다.

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { FeatureRowDto, FeaturesDto } from '@/core/app/settings/features'
import { common } from '@/core/locales/ko'

const t = common.features
const API = '/api/settings/features'

function lockTitle(r: FeatureRowDto): string {
  if (r.locked === 'basic') return t.basicTitle
  if (r.locked === 'used') return t.usedTitle(r.usedBy.map((x) => t.name[x]).join(' · '))
  return t.desc[r.id] ?? ''
}

export function FeatureForm({ dto }: { dto: FeaturesDto }) {
  const router = useRouter()
  const ref = useRef<HTMLDialogElement>(null)
  const id = useId()
  const [target, setTarget] = useState<FeatureRowDto | null>(null)
  const [reason, setReason] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  function ask(r: FeatureRowDto) {
    setTarget(r); setReason(''); setError('')
    ref.current?.showModal()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!target) return
    if (!reason.trim()) { setError(t.reasonMissing); return }
    setBusy(true); setError('')
    const res = await fetch(API, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: target.id, on: !target.on, reason }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({})) as { message?: string }
      setError(j.message ?? t.unknown)
      return
    }
    ref.current?.close()
    router.refresh()
  }

  const turningOff = target?.on ?? false
  const name = target ? t.name[target.id] ?? target.id : ''
  const purge = target ? t.purge[target.id] : undefined

  return (
    <section className="card features" aria-labelledby={`${id}-head`}>
      <h2 id={`${id}-head`} className="sr-only">{t.label}</h2>
      {dto.groups.map((g) => (
        <fieldset key={g.group} className="features__group">
          <legend className="features__legend">{t.group[g.group]}</legend>
          {g.rows.length > 0 && <ul className="features__list">
            {g.rows.map((r) => (
              <li key={r.id}>
                <label className="features__item" title={lockTitle(r)}>
                  <input
                    type="checkbox" checked={r.on} disabled={r.locked !== null}
                    aria-haspopup="dialog"
                    onChange={(e) => { e.preventDefault(); ask(r) }}
                  />
                  <span>{t.name[r.id] ?? r.id}</span>
                </label>
              </li>
            ))}
          </ul>}
        </fieldset>
      ))}

      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} className="log-review__dialog-title">{turningOff ? t.offTitle(name) : t.onTitle(name)}</h2>
        {turningOff && target && (
          <>
            <p className="features__counts">{t.counts(target.footprint)}</p>
            <p className="features__keep" title={purge}>{t.keep}</p>
          </>
        )}
        <form onSubmit={save} className="log-review__form" noValidate>
          <label className="log-review__field" htmlFor={`${id}-reason`}>
            {t.reason}
            <textarea id={`${id}-reason`} rows={3} maxLength={200} value={reason} required autoFocus placeholder={t.reasonPlaceholder}
              aria-invalid={!!error || undefined} aria-describedby={error ? `${id}-err` : undefined}
              onChange={(e) => { setReason(e.target.value); if (error) setError('') }} />
          </label>
          {error && <p id={`${id}-err`} role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{t.cancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy}>{turningOff ? t.off : t.on}</button>
          </div>
        </form>
      </dialog>
    </section>
  )
}
