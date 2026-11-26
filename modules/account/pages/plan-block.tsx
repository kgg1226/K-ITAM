'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { PlanDto } from '../dto'
import { seatClass, seatWidth } from '@/core/domain/seat'
import { ko } from '../locales/ko'

const EMPTY = { name: '', seatTotal: '', unitPrice: '', currency: 'KRW' }

/**
 * 플랜 목록과 등록·수정·삭제. 소프트웨어 상세 안에 둔다.
 *
 * **좌석 상한을 비우면 `null` 이다 — 0 과 뜻이 다르다.** 0 은 "좌석이 없다",
 * null 은 "상한이 없다"(뷰어)이다. 빈 칸을 0 으로 바꾸지 않는다(03-flows 10).
 *
 * **플랜 단가는 참고값이다**(03-decisions 9-3, 리뷰 R-29). 비용은 계약 금액만 센다 — 목록 줄에 단가를 금액으로 보이지 않고,
 * 등록 · 수정 칸에만 "단가(참고)" 로 둔다. `showPrice` 는 그 칸을 보일지(공개 범위 `software.planPrice`)다.
 */
export function PlanBlock({
  softwareId, plans, canWrite, canDelete, showPrice,
}: {
  softwareId: string
  plans: PlanDto[]
  canWrite: boolean
  /** 플랜 지우기 — `software` 삭제(05-questions U3-9). 고치기는 수정이다. */
  canDelete: boolean
  showPrice: boolean
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [editing, setEditing] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [f, setF] = useState(EMPTY)

  function startEdit(p: PlanDto) {
    setEditing(p.id)
    setOpen(false)
    setF({
      name: p.name ?? '',
      seatTotal: p.seatTotal == null ? '' : String(p.seatTotal),
      unitPrice: p.unitPrice ?? '',
      currency: p.currency ?? 'KRW',
    })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const target = plans.find((p) => p.id === editing)
    const body = {
      ...(editing ? { version: target?.version ?? 0 } : { softwareId }),
      name: f.name.trim(),
      // 빈 칸은 null — 상한 없음. 0 으로 바꾸지 않는다.
      seatTotal: f.seatTotal.trim() === '' ? null : Number(f.seatTotal),
      unitPrice: f.unitPrice.trim() || null,
      currency: f.unitPrice.trim() ? f.currency : null,
    }
    const res = await fetch(
      editing ? `/api/account/plans/${editing}` : '/api/account/plans',
      {
        method: editing ? 'PATCH' : 'POST',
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
    setF(EMPTY)
    setOpen(false)
    setEditing('')
    router.refresh()
  }

  async function remove(p: PlanDto) {
    setBusy(true)
    setError('')
    const res = await fetch(`/api/account/plans/${p.id}`, { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  const form = (
    <form className="inline-form" onSubmit={submit}>
      <div>
        <label htmlFor="plan-name">{ko.planName}</label>
        <input
          id="plan-name" required maxLength={60} value={f.name}
          onChange={(e) => setF({ ...f, name: e.target.value })}
        />
      </div>
      <div>
        <label htmlFor="plan-seats">{ko.colSeat}</label>
        <input
          id="plan-seats" inputMode="numeric" value={f.seatTotal} placeholder={ko.seatUnlimited}
          onChange={(e) => setF({ ...f, seatTotal: e.target.value })}
        />
        <small>{ko.seatEmptyHelp}</small>
      </div>
      {showPrice && (
        <>
          <div>
            <label htmlFor="plan-price">{ko.unitPrice}</label>
            <input
              id="plan-price" inputMode="decimal" value={f.unitPrice} aria-describedby="plan-price-help"
              onChange={(e) => setF({ ...f, unitPrice: e.target.value })}
            />
            <small id="plan-price-help">{ko.unitPriceHelp}</small>
          </div>
          <div>
            <label htmlFor="plan-cur">{ko.currency}</label>
            <input
              id="plan-cur" maxLength={3} value={f.currency}
              onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })}
            />
          </div>
        </>
      )}
      {error && <p className="field-error">{error}</p>}
      <button type="submit" className="btn btn--primary" disabled={busy}>
        {ko.save}
      </button>
      <button
        type="button" className="btn"
        onClick={() => {
          setOpen(false)
          setEditing('')
          setError('')
        }}
      >
        {ko.cancel}
      </button>
    </form>
  )

  return (
    <section className="costs__block">
      <h2>
        {ko.planTitle}
        <span className="count">{plans.length}</span>
        {canWrite && !open && !editing && (
          <button type="button" className="btn" onClick={() => setOpen(true)}>
            {ko.add}
          </button>
        )}
      </h2>

      {open && form}

      {plans.length === 0 && !open ? (
        <p className="empty">{ko.planEmpty}</p>
      ) : (
        <ul className="plans">
          {plans.map((p) =>
            editing === p.id ? (
              <li key={p.id}>{form}</li>
            ) : (
              <li key={p.id} className="plans__row">
                <div className="plans__name">
                  {p.name ?? '—'}
                  {(p.over ?? 0) > 0 && (
                    <span className="tag tag--warn">
                      {ko.seatOver} {p.over}
                    </span>
                  )}
                </div>
                {/* 좌석이 이 사람에게 숨김이면(software.seats) 칸이 오지 않는다 — 칸째 그리지 않는다(단계 U-4) */}
                {p.used !== undefined && p.seatTotal !== undefined && (
                <div className="plans__seat">
                  {/* 상한이 없으면 `12 / 무제한` 으로 적고 막대를 그리지 않는다 — screens.md */}
                  <span className="num">
                    {p.seatTotal === null
                      ? `${p.members} / ${ko.seatUnlimited}`
                      : `${p.used} / ${p.seatTotal}`}
                  </span>
                  {p.seatTotal !== null && (
                    <span className="seat__bar">
                      <span
                        className={seatClass(p.used, p.seatTotal)}
                        style={{ width: `${seatWidth(p.used, p.seatTotal)}%` }}
                      />
                    </span>
                  )}
                </div>
                )}
                {canWrite && (
                  <span className="plans__tools">
                    <button type="button" className="btn" onClick={() => startEdit(p)}>
                      {ko.edit}
                    </button>
                    {canDelete && (
                      <button
                        type="button" className="btn btn--danger"
                        disabled={busy} onClick={() => remove(p)}
                      >
                        {ko.remove}
                      </button>
                    )}
                  </span>
                )}
              </li>
            ),
          )}
        </ul>
      )}
      {error && !open && !editing && <p className="field-error">{error}</p>}
    </section>
  )
}
