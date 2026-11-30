'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { amount } from '@/core/domain/money-view'
import {
  PRICE_BASIS_DEFAULT, PRICE_BASIS_OTHER, monthlyUnitPrice, priceBasisKind, type PriceBasisKind,
} from '@/core/domain/plan-price'
import type { PlanDto } from '../dto'
import { planBody } from '../rules'
import { ko } from '../locales/ko'

/**
 * 플랜 추가 · 수정 · 삭제 칸(screens.md "소프트웨어 상세 — 계정 탭", 03-decisions 13-66, 리뷰 R-37). 소프트웨어 상세의 오른쪽 영역에 열린다.
 *
 * - **좌석 상한을 비우면 무제한이다 — 0 과 뜻이 다르다**(03-flows 10). 빈 칸을 0 으로 바꾸지 않는다.
 * - **단가 기준** — 그 단가가 몇 달 치인가. 월 · 연 · 기타(분기 · 반기 · 2년 … 10년). 고르면 "월로 환산" 이 바로 바뀐다.
 *   셈은 `core/domain/plan-price.ts` 하나다(요약 표의 "좌석당 월 단가" 와 같은 함수).
 * - 단가 칸들은 `showPrice`(공개 범위 `software.planPrice`)일 때만 — 숨김인 사람이 고쳐도 단가는 그대로다(`planBody`).
 * - 플랜 단가는 R-38 까지 참고값이다 — 비용은 계약 금액만 센다(03-decisions 9-3 → 13-74).
 *
 * 저장 · 삭제가 끝나면 `closeHref` 로 돌아가 영역을 닫는다.
 */
export function PlanForm({ softwareId, plan, mode, showPrice, closeHref }: {
  softwareId: string
  /** 고칠 · 지울 플랜. 추가면 없다 */
  plan?: PlanDto
  mode: 'add' | 'edit' | 'delete'
  showPrice: boolean
  closeHref: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const months0 = plan?.unitPriceMonths ?? PRICE_BASIS_DEFAULT
  const [f, setF] = useState({
    name: plan?.name ?? '',
    seatTotal: plan?.seatTotal == null ? '' : String(plan.seatTotal),
    unitPrice: plan?.unitPrice ?? '',
    currency: plan?.currency ?? 'KRW',
    unitPriceMonths: months0,
  })
  // "기타" 를 눌렀을 때 고르기 칸이 처음 가리킬 값 — 고쳐 둔 값이 기타면 그것, 아니면 분기
  const [other, setOther] = useState(priceBasisKind(months0) === 'OTHER' ? months0 : PRICE_BASIS_OTHER[0]!)
  const kind = priceBasisKind(f.unitPriceMonths)
  const hasPrice = f.unitPrice.trim() !== ''
  const monthly = hasPrice ? monthlyUnitPrice(f.unitPrice, f.unitPriceMonths) : null

  function pickKind(k: PriceBasisKind) {
    setF({ ...f, unitPriceMonths: k === 'MONTH' ? 1 : k === 'YEAR' ? 12 : other })
  }

  async function send(method: 'POST' | 'PATCH' | 'DELETE', body?: Record<string, unknown>) {
    setBusy(true)
    setError('')
    const res = await fetch(method === 'POST' ? '/api/account/plans' : `/api/account/plans/${plan!.id}`, {
      method,
      ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    // 영역을 닫고 표를 새로 읽는다. 닫힌 뒤에야 단추를 푼다 — 두 번 눌러 두 번 보내지 않게
    router.replace(closeHref)
    router.refresh()
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const editing = mode === 'edit'
    const body = planBody(f, { showPrice, editing })
    void send(editing ? 'PATCH' : 'POST', editing ? { version: plan!.version, ...body } : { softwareId, ...body })
  }

  if (mode === 'delete') {
    return (
      <div className="plan-form">
        <p className="plan-form__ask">{ko.planDeleteAsk(plan?.name ?? '—')}</p>
        <p className="plan-form__help">{ko.planDeleteHelp}</p>
        {error && <p className="field-error" role="alert">{error}</p>}
        <div className="plan-form__end">
          <button type="button" className="btn" disabled={busy} onClick={() => router.replace(closeHref)}>{ko.cancel}</button>
          <button type="button" className="btn btn--danger" disabled={busy} onClick={() => void send('DELETE')}>{ko.remove}</button>
        </div>
      </div>
    )
  }

  return (
    <form className="plan-form" onSubmit={submit}>
      <div className="plan-form__field">
        <label htmlFor="plan-name">{ko.planName}</label>
        <input id="plan-name" required maxLength={60} value={f.name} autoComplete="off" onChange={(e) => setF({ ...f, name: e.target.value })} />
      </div>
      <div className="plan-form__field">
        <label htmlFor="plan-seats">{ko.seatCap}</label>
        <input
          id="plan-seats" inputMode="numeric" pattern="\d*" autoComplete="off" value={f.seatTotal} placeholder={ko.seatUnlimited}
          aria-describedby="plan-seats-help" onChange={(e) => setF({ ...f, seatTotal: e.target.value })}
        />
        <small id="plan-seats-help">{ko.seatEmptyHelp}</small>
      </div>
      {showPrice && (
        <>
          <div className="plan-form__pair">
            <div className="plan-form__field">
              <label htmlFor="plan-price">{ko.unitPrice}</label>
              <input
                id="plan-price" inputMode="decimal" autoComplete="off" value={f.unitPrice} aria-describedby="plan-price-help"
                onChange={(e) => setF({ ...f, unitPrice: e.target.value })}
              />
              <small id="plan-price-help">{ko.unitPriceHelp}</small>
            </div>
            <div className="plan-form__field plan-form__field--cur">
              <label htmlFor="plan-cur">{ko.currency}</label>
              <input id="plan-cur" maxLength={3} autoComplete="off" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value.toUpperCase() })} />
            </div>
          </div>
          {/* 서로 배타인 셋은 늘 보이는 라디오로 — 기타만 고르기 칸을 연다(Modern Web Guidance "forms") */}
          <fieldset className="plan-form__basis">
            <legend>{ko.priceBasis}</legend>
            <div className="plan-form__radios">
              {([['MONTH', ko.basisMonth], ['YEAR', ko.basisYear], ['OTHER', ko.basisOther]] as const).map(([k, label]) => (
                <span key={k} className="plan-form__radio">
                  <input type="radio" id={`plan-basis-${k}`} name="plan-basis" checked={kind === k} onChange={() => pickKind(k)} />
                  <label htmlFor={`plan-basis-${k}`}>{label}</label>
                </span>
              ))}
              {kind === 'OTHER' && (
                <select
                  aria-label={ko.basisOtherPick} value={f.unitPriceMonths}
                  onChange={(e) => { const m = Number(e.target.value); setOther(m); setF({ ...f, unitPriceMonths: m }) }}
                >
                  {PRICE_BASIS_OTHER.map((m) => <option key={m} value={m}>{ko.basisName(m)}</option>)}
                </select>
              )}
            </div>
            <small>{ko.basisOtherHelp}</small>
          </fieldset>
          <p className="plan-form__monthly">
            <span>{ko.monthly}</span>
            {/* 단가 · 기준을 고치면 바로 바뀐다(13-66). 글자를 칠 때마다 읽어 주지 않게 output 은 조용히 둔다 */}
            <output htmlFor="plan-price plan-basis-MONTH plan-basis-YEAR plan-basis-OTHER" aria-live="off">
              {monthly === null
                ? (hasPrice ? '—' : ko.monthlyNone)
                : <><b className="num">{amount(monthly, f.currency || null)}</b> <span className="num">{ko.monthlyCalc(amount(f.unitPrice.trim(), f.currency || null), f.unitPriceMonths)}</span></>}
            </output>
          </p>
        </>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="plan-form__end">
        <button type="button" className="btn" disabled={busy} onClick={() => router.replace(closeHref)}>{ko.cancel}</button>
        <button type="submit" className="btn btn--primary" disabled={busy}>{mode === 'edit' ? ko.save : ko.planCreate}</button>
      </div>
    </form>
  )
}
