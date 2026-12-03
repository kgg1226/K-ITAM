'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { CompanyDto } from '@/core/app/settings/company'
import { checkAssetNoFormat, fillAssetNo } from '@/core/domain/asset-no-format'
import { settingsText as t } from '@/core/locales/ko'

/**
 * 관리자 설정 › 회사 정보(screens.md, 05-questions U6-3 (가)). 회사명과 자산번호 양식.
 * 양식은 입력하는 대로 **서버와 같은 함수**로 검사하고 다음 번호를 미리 보인다 — 일련번호는 바꿔도 이어진다.
 * 수정 권한이 없으면 글로만 보이고 저장 단추가 없다.
 */
export function CompanyForm({ dto, editable }: { dto: CompanyDto; editable: boolean }) {
  const router = useRouter()
  const [name, setName] = useState(dto.companyName)
  const [format, setFormat] = useState(dto.assetNoFormat)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const bad = checkAssetNoFormat(format)
  const preview = bad ? null : fillAssetNo(format.trim(), 'NB', dto.nextSeq, dto.year)

  async function save() {
    setBusy(true)
    setError('')
    setDone('')
    const res = await fetch('/api/settings/company', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ companyName: name, assetNoFormat: format }),
    })
    setBusy(false)
    const j = (await res.json().catch(() => null)) as { changed?: number; message?: string } | null
    if (!res.ok) { setError(j?.message ?? t.failed); return }
    setDone(j?.changed ? t.saved : t.noChange)
    router.refresh()
  }

  if (!editable) {
    return (
      <div className="settings__card">
        <p className="form-help">{t.readOnlyHelp}</p>
        <dl className="settings__kv">
          <dt id="company-name">{t.companyName}</dt>
          <dd>{dto.companyName || '—'}</dd>
          <dt id="asset-no">{t.assetNo}</dt>
          <dd className="settings__mono">{dto.assetNoFormat}</dd>
        </dl>
      </div>
    )
  }

  return (
    <div className="settings__card">
      <div className="settings__form">
        <label htmlFor="company-name">{t.companyName}</label>
        <div>
          <input id="company-name" className="input" value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setDone('') }} />
          <p className="form-help">{t.companyNameHelp}</p>
        </div>
        <label htmlFor="asset-no">{t.assetNo}</label>
        <div>
          <input
            id="asset-no" className="input settings__mono" value={format} maxLength={40}
            onChange={(e) => { setFormat(e.target.value); setDone('') }}
            aria-invalid={bad ? true : undefined} aria-describedby="asset-no-help"
          />
          <p className="form-help" id="asset-no-help">{t.assetNoHelp}</p>
          {bad ? <p className="field-error" role="alert">{bad}</p> : <p className="settings__preview settings__mono">{t.assetNoPreview(preview!)}</p>}
        </div>
      </div>
      <p className="form-help">{t.logoLater}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
      {done && <p className="field-done">{done}</p>}
      <div className="settings__actions">
        <button type="button" className="btn btn--primary" disabled={busy || Boolean(bad) || name.trim().length === 0} onClick={save}>
          {t.save}
        </button>
      </div>
    </div>
  )
}
