'use client'

import { useRouter } from 'next/navigation'
import { useId, useState } from 'react'
import { ko } from '../locales/ko'
import { DateInput } from '@/core/ui/date-input'

const d = ko.dash

/** 개별 구매가 · 취득일 입력(02-data-model `asset.purchasePrice`). 비우고 저장하면 개별 값을 지운다. */
export function PurchaseForm({ assetId, version, price, day }: { assetId: string; version: number; price: string | null; day: string | null }) {
  const dayId = useId()
  const router = useRouter()
  const [p, setP] = useState(price ?? '')
  const [dt, setDt] = useState(day ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    setDone(false)
    const res = await fetch(`/api/cost/assets/${assetId}/purchase`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, purchasePrice: p.trim() || null, purchasedAt: dt || null }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    setDone(true)
    await router.refresh()
    setBusy(false)
  }

  return (
    <form className="purchase__form" onSubmit={save}>
      <label>
        {d.purchasePrice}
        <input inputMode="numeric" pattern="\d*" value={p} onChange={(e) => setP(e.target.value.replace(/[^\d]/g, ''))} />
      </label>
      {/* 날짜 칸은 감싸지 않고 for 로 잇는다 — 감싸면 달력 단추의 이름이 칸 이름에 섞인다(리뷰 R-40) */}
      <div className="purchase__field">
        <label htmlFor={dayId}>{d.purchaseDay}</label>
        <DateInput id={dayId} value={dt} onChange={setDt} />
      </div>
      {/* 이 상자의 주 동작 — 주 단추 모양(리뷰 R-65 아) */}
      <button type="submit" className="btn btn--primary" disabled={busy}>{d.save}</button>
      {error ? <p className="field-error" role="alert">{error}</p> : null}
      {done ? <p className="field-done" role="status">{d.saved}</p> : null}
    </form>
  )
}
