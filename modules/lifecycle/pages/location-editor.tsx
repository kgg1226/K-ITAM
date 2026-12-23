'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

// 설치 위치 추가 · 수정 · 삭제 칸(03-flows 26 "설치 위치 목록", 리뷰 R-268). 서버 판정(권한 · 이름 · 자산 남음)이 정본이고 이 칸은 보낼 뿐이다
const w = ko.location
const API = '/api/lifecycle/locations'

async function send(url: string, method: string, body?: unknown): Promise<string | null> {
  const res = await fetch(url, { method, headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined })
  if (res.ok) return null
  const j = await res.json().catch(() => ({}))
  return (j as { message?: string }).message ?? w.stale
}

function Fields({ name, zone, onName, onZone }: { name: string; zone: boolean; onName: (v: string) => void; onZone: (v: boolean) => void }) {
  return (
    <>
      <label className="locations__field">
        <span>{w.nameLabel}</span>
        <input type="text" value={name} maxLength={60} required onChange={(e) => onName(e.target.value)} />
      </label>
      <label className="locations__check">
        <input type="checkbox" checked={zone} onChange={(e) => onZone(e.target.checked)} />
        {w.zoneLabel}
      </label>
    </>
  )
}

export function LocationAdd({ base }: { base: string }) {
  const router = useRouter()
  const [name, setName] = useState('')
  const [zone, setZone] = useState(false)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  return (
    <form
      className="locations__form" aria-label={w.add}
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true); setError('')
        const err = await send(API, 'POST', { name, protectedZone: zone })
        setBusy(false)
        if (err) { setError(err); return }
        router.push(base)
        router.refresh()
      }}
    >
      <Fields name={name} zone={zone} onName={setName} onZone={setZone} />
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="locations__buttons">
        <Link className="btn" href={base}>{w.cancel}</Link>
        <button type="submit" className="btn btn--primary" disabled={busy}>{w.save}</button>
      </div>
    </form>
  )
}

export function LocationRowActions({ row, base, editing }: {
  row: { id: string; version: number; name: string; protectedZone: boolean | null; count: number }; base: string; editing: boolean
}) {
  const router = useRouter()
  const [name, setName] = useState(row.name)
  const [zone, setZone] = useState(row.protectedZone === true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  if (!editing) {
    return (
      <span className="locations__row-buttons">
        <Link className="btn btn--sm" href={`${base}?edit=${row.id}`}>{w.edit}</Link>
        <button
          type="button" className="btn btn--sm" disabled={row.count > 0 || busy} title={row.count > 0 ? w.inUseTitle : undefined}
          onClick={async () => {
            setBusy(true)
            const err = await send(`${API}/${row.id}`, 'DELETE')
            setBusy(false)
            if (err) { setError(err); return }
            router.refresh()
          }}
        >{w.remove}</button>
        {error && <span className="field-error" role="alert">{error}</span>}
      </span>
    )
  }
  return (
    <form
      className="locations__form locations__form--row" aria-label={`${row.name} ${w.edit}`}
      onSubmit={async (e) => {
        e.preventDefault()
        setBusy(true); setError('')
        const err = await send(`${API}/${row.id}`, 'PATCH', { version: row.version, name, protectedZone: zone })
        setBusy(false)
        if (err) { setError(err); return }
        router.push(base)
        router.refresh()
      }}
    >
      <Fields name={name} zone={zone} onName={setName} onZone={setZone} />
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="locations__buttons">
        <Link className="btn btn--sm" href={base}>{w.cancel}</Link>
        <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>{w.save}</button>
      </div>
    </form>
  )
}
