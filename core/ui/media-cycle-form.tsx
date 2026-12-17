'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { MEDIA_REVIEW_CYCLES, type MediaReviewCycle } from '@/core/domain/periodic-check'
import { common, settingsText as t } from '@/core/locales/ko'

/**
 * 보조저장매체 실태 점검 주기(03-decisions 13-255, 리뷰 R-193) — 관리자 설정 › 회사 정보의 카드 하나. 최고 관리자에게만 그린다.
 * 화면 글은 13-247 — 설명 문장 없이 칸 이름과 고르기 칸만.
 */
export function MediaCycleForm({ cycle }: { cycle: MediaReviewCycle }) {
  const router = useRouter()
  const [value, setValue] = useState<MediaReviewCycle>(cycle)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')

  async function save() {
    setBusy(true); setError(''); setDone('')
    const res = await fetch('/api/settings/media-review-cycle', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ cycle: value }),
    })
    setBusy(false)
    const j = (await res.json().catch(() => null)) as { changed?: number; message?: string } | null
    if (!res.ok) { setError(j?.message ?? t.failed); return }
    setDone(j?.changed ? t.saved : t.noChange)
    router.refresh()
  }

  return (
    <div className="settings__card">
      <div className="settings__form">
        <label htmlFor="media-cycle">{common.mediaCycleLabel}</label>
        <div>
          <select id="media-cycle" className="input" value={value}
            onChange={(e) => { setValue(e.target.value as MediaReviewCycle); setDone('') }}>
            {MEDIA_REVIEW_CYCLES.map((c) => <option key={c} value={c}>{common.mediaCycle[c]}</option>)}
          </select>
        </div>
      </div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {done && <p className="field-done">{done}</p>}
      <div className="settings__actions">
        <button type="button" className="btn btn--primary" disabled={busy} onClick={save}>{t.save}</button>
      </div>
    </div>
  )
}
