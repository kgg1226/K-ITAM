'use client'

import { useRouter } from 'next/navigation'
import { useEffect, useId, useRef, useState } from 'react'
import { ko } from '../locales/ko'
import { DateInput } from '@/core/ui/date-input'

const d = ko.dash

/**
 * 자산 상세 "구매 정보" 의 값 한 줄과 여닫는 입력 칸(screens/cost "다른 화면에 더하는 칸", 03-decisions 13-407 ② · 리뷰 R-360).
 * 값 줄(`value`, 서버가 그린 "2026/12/30 · ₩1,890,000" 과 태그) 끝에 "수정"(값이 없으면 "입력") 버튼 — `aria-expanded` 로 열린 상태를 알린다.
 * 열면 구매가 칸으로, 저장하거나 취소하면 이 버튼으로 초점을 옮긴다. 취소하면 적은 값을 버린다. 저장에 실패하면 칸을 닫지 않는다.
 * 저장하면 칸을 닫고 값 줄 끝에 "저장했습니다." 를 한 번 보인다. 비우고 저장하면 개별 값을 지운다(02-data-model `asset.purchasePrice`).
 */
export function PurchaseForm({ assetId, version, price, day, empty, children }: {
  assetId: string; version: number; price: string | null; day: string | null
  /** 값이 하나도 없으면 "입력", 있으면 "수정" */
  empty: boolean
  /** 값 줄 — 서버 쪽에서 그린 값과 태그 */
  children: React.ReactNode
}) {
  const formId = useId()
  const dayId = useId()
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [p, setP] = useState(price ?? '')
  const [dt, setDt] = useState(day ?? '')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // 취득일이 거절되면(미래 날짜 · 없는 날, 13-427 · R-384) 그 칸에 aria-invalid · 오류 줄을 잇고 초점을 옮긴다. 고치기 시작하면 끈다
  const [dayInvalid, setDayInvalid] = useState(false)
  const errorId = useId()
  const [done, setDone] = useState(false)
  const toggle = useRef<HTMLButtonElement>(null)
  const priceBox = useRef<HTMLInputElement>(null)
  // 연 직후에만 초점을 구매가 칸으로 — 다시 그릴 때마다 옮기지 않는다
  const focusPrice = useRef(false)
  useEffect(() => {
    if (open && focusPrice.current) { focusPrice.current = false; priceBox.current?.focus() }
  }, [open])

  function show() {
    setP(price ?? ''); setDt(day ?? ''); setError(''); setDayInvalid(false); setDone(false)
    focusPrice.current = true; setOpen(true)
  }
  function close() {
    setOpen(false); setError(''); setDayInvalid(false)
    toggle.current?.focus()
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError(''); setDayInvalid(false)
    const res = await fetch(`/api/cost/assets/${assetId}/purchase`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version, purchasePrice: p.trim() || null, purchasedAt: dt || null }),
    })
    if (!res.ok) {
      const j: { message?: string; field?: string } = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      if (j.field === 'purchasedAt') { setDayInvalid(true); document.getElementById(dayId)?.focus() }
      return
    }
    setDone(true)
    close()
    router.refresh()
    setBusy(false)
  }

  return (
    <>
      <dl>
        <dt>{d.purchaseDayPrice}</dt>
        <dd>
          {children}{' '}
          <button
            ref={toggle} type="button" className="btn-link purchase__toggle" aria-expanded={open} aria-controls={formId}
            aria-label={empty ? d.purchaseEnterLabel : d.purchaseEditLabel}
            onClick={() => (open ? close() : show())}
          >
            {empty ? d.purchaseEnter : d.purchaseEdit}
          </button>
          {/* 저장 결과 한 줄 — 자리는 늘 두고 글만 채운다(새로 끼운 영역은 읽히지 않는다) */}
          <span className="purchase__done" role="status">{done ? d.saved : ''}</span>
        </dd>
      </dl>
      <form id={formId} className="purchase__form" onSubmit={save} hidden={!open}>
        <label>
          {d.purchasePrice}
          <input ref={priceBox} inputMode="numeric" autoComplete="off" value={p} onChange={(e) => setP(e.target.value.replace(/[^\d]/g, ''))} />
        </label>
        {/* 날짜 칸은 감싸지 않고 for 로 잇는다 — 감싸면 달력 버튼의 이름이 칸 이름에 섞인다(리뷰 R-40) */}
        <div className="purchase__field">
          <label htmlFor={dayId}>{d.purchaseDay}</label>
          <DateInput
            id={dayId} value={dt} invalid={dayInvalid} aria-describedby={dayInvalid ? errorId : undefined}
            onChange={(v) => { setDt(v); setDayInvalid(false) }}
          />
        </div>
        {/* 이 상자의 주 동작 — 주 버튼 모양(리뷰 R-65 아) */}
        <button type="submit" className="btn btn--primary" disabled={busy}>{d.save}</button>
        <button type="button" className="btn" onClick={close} disabled={busy}>{d.purchaseCancel}</button>
        {error ? <p id={errorId} className="field-error" role="alert">{error}</p> : null}
      </form>
    </>
  )
}
