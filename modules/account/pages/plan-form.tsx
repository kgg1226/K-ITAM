'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { PRICE_BASIS_DEFAULT } from '@/core/domain/plan-price'
import type { PlanDto, SeatSkuChoiceDto } from '../dto'
import { planBody } from '../rules'
import { ko } from '../locales/ko'
import { PlanPriceFields } from './plan-price-fields'

/**
 * 플랜 추가 · 수정 · 삭제 칸(screens.md "소프트웨어 상세 — 계정 탭", 03-decisions 13-66, 리뷰 R-37). 소프트웨어 상세의 오른쪽 영역에 열린다.
 *
 * - **좌석 상한을 비우면 무제한이다 — 0 과 뜻이 다르다**(03-flows 10). 빈 칸을 0 으로 바꾸지 않는다.
 * - 단가 · 통화 · 단가 기준 · 월로 환산은 `PlanPriceFields` 조각이다(소프트웨어 등록 칸의 기본 플랜과 같은 조각).
 * - 단가 칸들은 `showPrice`(공개 범위 `software.planPrice`)일 때만 — 숨김인 사람이 고쳐도 단가는 그대로다(`planBody`).
 * - **플랜 단가가 비용의 기준이다**(03-decisions 13-74 · 13-121, 리뷰 R-38) — 단가가 있으면 좌석 × 단가로 세고, 그 플랜을 덮는 계약은 비교에만 쓴다.
 * - 플랜을 처음 더할 때(기본 플랜만 있을 때) 기본 플랜의 계정을 이 플랜으로 옮길지 묻는다(13-123, `defaultAccounts`).
 *
 * 저장 · 삭제가 끝나면 `closeHref` 로 돌아가 영역을 닫는다.
 */
export function PlanForm({ softwareId, plan, mode, showPrice, closeHref, defaultAccounts = 0, seatSku = null }: {
  softwareId: string
  /** 고칠 · 지울 플랜. 추가면 없다 */
  plan?: PlanDto
  mode: 'add' | 'edit' | 'delete'
  showPrice: boolean
  closeHref: string
  /** 기본 플랜만 있는 소프트웨어에 플랜을 더할 때 그 기본 플랜의 계정 수 — 0 이면 묻지 않는다(13-123) */
  defaultAccounts?: number
  /**
   * 업무 도구 "연동 라이선스" 선택 칸(screens 플랜 수정, 13-349 ④) — 기능이 켜졌고 연결 정보가 있을 때만 서버가 준다(아니면 null, 칸 없음).
   * 맨 위 "연결 안 함", 값 "라이선스 이름 · 할당 n"(원문 코드는 title), 다른 플랜에 연결된 라이선스는 비활성 · title 에 그 플랜
   */
  seatSku?: SeatSkuChoiceDto | null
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
  const [move, setMove] = useState(true)
  // 선택 값은 "공급자|SKU" — 한 SKU 키가 두 공급자에 겹칠 수 있어 함께 든다
  const seatNow = seatSku?.current ? (seatSku.options.find((o) => o.skuKey === seatSku.current && o.takenBy === null)?.provider ?? '') + '|' + seatSku.current : ''
  const [seatPick, setSeatPick] = useState(seatNow)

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
    // 연동 라이선스는 따로 저장한다(한 SKU 한 플랜 검사가 그 요청에 있다) — 바뀌었을 때만
    if (method === 'PATCH' && seatSku && seatPick !== seatNow) {
      const [provider, skuKey] = seatPick ? seatPick.split('|') : [null, null]
      const r2 = await fetch('/api/account/seat-sync/plan-sku', {
        method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId: plan!.id, provider, skuKey }),
      }).catch(() => null)
      if (!r2?.ok) {
        const j = await r2?.json().catch(() => null) as { message?: string } | null
        setError(j?.message ?? ko.failed)
        setBusy(false)
        router.refresh()
        return
      }
    }
    // 영역을 닫고 표를 새로 읽는다. 닫힌 뒤에야 단추를 푼다 — 두 번 눌러 두 번 보내지 않게
    router.replace(closeHref)
    router.refresh()
  }

  function submit(e: React.FormEvent) {
    e.preventDefault()
    const editing = mode === 'edit'
    const body = planBody(f, { showPrice, editing, currencyWas: plan?.currency ?? null })
    void send(editing ? 'PATCH' : 'POST', editing
      ? { version: plan!.version, ...body }
      : { softwareId, ...body, ...(defaultAccounts > 0 ? { moveDefaultAccounts: move } : {}) })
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
        <PlanPriceFields
          idPrefix="plan" value={f}
          onChange={(v) => setF({ ...f, ...v })}
        />
      )}
      {mode === 'edit' && seatSku && (
        <div className="plan-form__field">
          <label htmlFor="plan-seat-sku">{ko.seatSkuLabel}</label>
          <select id="plan-seat-sku" value={seatPick} disabled={busy} onChange={(e) => setSeatPick(e.target.value)}>
            <option value="">{ko.seatSkuNone}</option>
            {seatSku.options.map((o) => (
              <option key={`${o.provider}|${o.skuKey}`} value={`${o.provider}|${o.skuKey}`} disabled={o.takenBy !== null}
                title={o.takenBy ? ko.seatSkuTaken(o.takenBy) : o.code}>
                {o.label}
              </option>
            ))}
          </select>
        </div>
      )}
      {/* 플랜을 처음 더할 때 — 기본 플랜의 계정을 이 플랜으로 옮길지(03-decisions 13-123, 리뷰 R-38). 켜 두면 옮긴다 */}
      {mode === 'add' && defaultAccounts > 0 && (
        <label className="inline-check plan-form__move">
          <input type="checkbox" checked={move} onChange={(e) => setMove(e.target.checked)} />
          {ko.planMoveDefault(defaultAccounts)}
        </label>
      )}
      {error && <p className="field-error" role="alert">{error}</p>}
      <div className="plan-form__end">
        <button type="button" className="btn" disabled={busy} onClick={() => router.replace(closeHref)}>{ko.cancel}</button>
        <button type="submit" className="btn btn--primary" disabled={busy}>{mode === 'edit' ? ko.save : ko.planCreate}</button>
      </div>
    </form>
  )
}
