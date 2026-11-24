'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { SoftwareDto, SoftwareType } from '../dto'
import { ko } from '../locales/ko'

const TYPES: SoftwareType[] = ['SAAS', 'INTERNAL', 'PACKAGE']

/**
 * 소프트웨어 등록·수정. **별도 화면을 만들지 않는다** — 화면 수를 27개로 묶은
 * 설계를 따른다(screens.md). 목록과 상세 안에서 접었다 편다.
 */
export function SoftwareForm({
  software, onDone,
}: {
  /** 수정일 때만 들어온다. */
  software?: SoftwareDto
  onDone?: () => void
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [f, setF] = useState({
    name: software?.name ?? '',
    vendor: software?.vendor ?? '',
    type: (software?.type ?? 'SAAS') as SoftwareType,
    note: software?.note ?? '',
    companyWide: software?.companyWide ?? false,
  })

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const body = {
      name: f.name.trim(),
      vendor: f.vendor.trim() || null,
      type: f.type,
      note: f.note.trim() || null,
      companyWide: f.companyWide,
      ...(software ? { version: software.version } : {}),
    }
    const res = await fetch(
      software ? `/api/account/software/${software.id}` : '/api/account/software',
      {
        method: software ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    )
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    if (!software) setF({ name: '', vendor: '', type: 'SAAS', note: '', companyWide: false })
    onDone?.()
    router.refresh()
  }

  return (
    <form className="inline-form" onSubmit={submit}>
      <div>
        <label htmlFor="sw-name">{ko.colName}</label>
        <input
          id="sw-name" required maxLength={120} value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
      </div>
      <div>
        <label htmlFor="sw-vendor">{ko.colVendor}</label>
        <input
          id="sw-vendor" maxLength={120} value={f.vendor}
          onChange={(e) => setF({ ...f, vendor: e.target.value })}
        />
      </div>
      <div>
        <label htmlFor="sw-type">{ko.colType}</label>
        <select
          id="sw-type" value={f.type}
          onChange={(e) => setF({ ...f, type: e.target.value as SoftwareType })}
        >
          {TYPES.map((t) => (
            <option key={t} value={t}>
              {ko.softwareType[t]}
            </option>
          ))}
        </select>
      </div>
      <div className="inline-form__wide">
        <label htmlFor="sw-note">{ko.colNote}</label>
        <input
          id="sw-note" maxLength={2000} value={f.note}
          onChange={(e) => setF({ ...f, note: e.target.value })}
        />
      </div>
      {/* 전사 공통(02-data-model software.companyWide, 단계 U-8) — 모든 재직자의 기본 라이선스로 본다 */}
      <label className="inline-check" title={ko.companyWideHelp}>
        <input type="checkbox" checked={f.companyWide} onChange={(e) => setF({ ...f, companyWide: e.target.checked })} />
        {ko.companyWide}
      </label>
      {error && <p className="field-error">{error}</p>}
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {ko.save}
      </button>
      {onDone && (
        <button type="button" className="btn" onClick={onDone}>
          {ko.cancel}
        </button>
      )}
    </form>
  )
}
