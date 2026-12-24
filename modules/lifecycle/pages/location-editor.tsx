'use client'

import { useId, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

// 설치 위치 추가 · 수정 · 삭제 칸(03-flows 26 "설치 위치 목록", 리뷰 R-268). 서버 판정(권한 · 이름 · 자산 남음)이 정본이고 이 칸은 보낼 뿐이다
// 다른 위치와 같은 이름으로 변경하면 저장 전에 합침 확인 창(13-353 · 리뷰 R-297) — 네이티브 dialog(showModal), 13-241 확인 창 조각과 같은 틀.
// 같은 이름 판정(대소문자 · 앞뒤 공백 무시)은 서버도 하며, 확인 표시(`merge: true`) 없는 합침은 서버가 거절한다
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

/** 같은 이름 — 대소문자 · 앞뒤 공백만 다른 것도 같다(13-353 ①) */
const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase()

export function LocationRowActions({ row, base, editing, others = [] }: {
  row: { id: string; version: number; name: string; protectedZone: boolean | null; count: number }; base: string; editing: boolean
  /** 다른 위치의 이름 — 합침 확인 창을 띄울지 판단한다(수정 중인 줄만 받는다) */
  others?: readonly string[]
}) {
  const router = useRouter()
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const [name, setName] = useState(row.name)
  const [zone, setZone] = useState(row.protectedZone === true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [target, setTarget] = useState('')

  async function save(merge: boolean) {
    setBusy(true); setError('')
    const err = await send(`${API}/${row.id}`, 'PATCH', { version: row.version, name, protectedZone: zone, ...(merge ? { merge: true } : {}) })
    setBusy(false)
    if (err) { setError(err); return }
    router.push(base)
    router.refresh()
  }

  function onClose() {
    const dialog = ref.current
    if (!dialog) return
    // Esc 는 값을 남기지 않고, 브라우저마다 지난 값을 지우는지가 달라 읽은 뒤 비운다(Modern Web Guidance `dialog`)
    const choice = dialog.returnValue
    dialog.returnValue = ''
    if (choice === 'merge') void save(true)
  }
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
    <>
      <form
        className="locations__form locations__form--row" aria-label={`${row.name} ${w.edit}`}
        onSubmit={(e) => {
          e.preventDefault()
          const hit = sameName(name, row.name) ? undefined : others.find((o) => sameName(o, name))
          if (hit !== undefined) { setTarget(hit); setError(''); ref.current?.showModal(); return }
          void save(false)
        }}
      >
        <Fields name={name} zone={zone} onName={setName} onZone={setZone} />
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="locations__buttons">
          <Link className="btn btn--sm" href={base}>{w.cancel}</Link>
          <button type="submit" className="btn btn--sm btn--primary" disabled={busy}>{w.save}</button>
        </div>
      </form>
      <dialog ref={ref} className="confirm-dialog locations__merge" aria-labelledby={`${id}-t`} aria-describedby={`${id}-b`} onClose={onClose}>
        {/* 1단계 제목은 화면 머리(page-head.tsx) 한 곳에만 둔다(tests/arch/day.test.ts) — 확인 창 제목은 h2 */}
        <h2 id={`${id}-t`} className="confirm-dialog__title">{w.mergeTitle(target)}</h2>
        <ul id={`${id}-b`} className="confirm-dialog__body locations__merge-lines">
          <li>{w.mergeMove(row.count)}</li>
          <li>{w.mergeDelete(row.name)}</li>
          <li>{w.mergeBasis(target)}</li>
        </ul>
        <p className="field-warn locations__merge-warn">{w.mergeWarn}</p>
        <form method="dialog" className="confirm-dialog__actions">
          {/* 안전한 쪽에 처음 포커스(Modern Web Guidance `dialog` — 되돌릴 수 없는 확인은 취소 쪽에 autofocus) */}
          <button type="submit" value="cancel" className="btn" autoFocus>{w.cancel}</button>
          <button type="submit" value="merge" className="btn btn--danger">{w.mergeDo}</button>
        </form>
      </dialog>
    </>
  )
}
