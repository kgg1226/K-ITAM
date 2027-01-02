'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { PRICE_BASIS_DEFAULT } from '@/core/domain/plan-price'
import { isPriceCurrency } from '@/core/domain/price-currency'
import { readMoneyInput, readSeatInput } from '@/core/domain/money-input'
import type { PlanDto, SeatSkuChoiceDto, SoftwareDto, SoftwareType } from '../dto'
import { ko } from '../locales/ko'
import { PlanPriceFields, type PlanPriceValues } from './plan-price-fields'
import { SeatSkuSelect, saveSeatSku, seatSkuNow } from './seat-sku-field'
import { FormGuard, formSaved } from '@/core/ui/leave-guard'

const TYPES: SoftwareType[] = ['SAAS', 'INTERNAL', 'PACKAGE']

/** 내년 예상 인상률 칸의 재료 — cost 가 만든다(금액 판정 · 자동 값 셈은 cost 의 일) */
export type SoftwareRaiseField = { admin: number | null; autoText: string }

/**
 * 소프트웨어 등록·수정. **별도 화면을 만들지 않는다** — 화면 수를 27개로 묶은
 * 설계를 따른다(screens.md). 목록과 상세 안에서 접었다 편다.
 *
 * **기본 플랜**(02-data-model `isDefault`, 03-decisions 13-123, 리뷰 R-38) — 등록 칸은 늘, 수정 칸은 기본 플랜이 남아 있을 때만 그 플랜의
 * 좌석 상한 · 좌석당 단가 · 단가 기준을 보인다. 플랜을 따로 두지 않는 소프트웨어도 단가로 센다. 단가 칸은 `showPrice`(공개 범위
 * `software.planPrice`)일 때만, 좌석 상한은 수정이면 좌석이 보일 때만(`software.seats` — 숨김이면 고치지 않는다).
 * 등록은 한 요청(`defaultPlan`)이고, 수정은 소프트웨어를 고친 뒤 바뀐 것이 있을 때만 그 플랜을 고친다(플랜 수정과 같은 요청).
 */
export function SoftwareForm({
  software, onDone, showPrice, defaultPlan, raise, seatSku = null, prefill, unlistedApp,
}: {
  /** 수정일 때만 들어온다. */
  software?: SoftwareDto
  onDone?: () => void
  /** 좌석당 단가 칸을 보일지 — `software.planPrice` */
  showPrice: boolean
  /** 수정일 때 남아 있는 기본 플랜 — 없으면 기본 플랜 칸을 그리지 않는다 */
  defaultPlan?: PlanDto
  /**
   * 내년 예상 인상률(%) 칸(02-data-model `expectedRaisePct`, screens "다른 화면에 더하는 칸", 리뷰 R-101) — 수정이고 금액을 볼 때만 cost 가 넘긴다.
   * `admin` 은 관리자가 적은 값, `autoText` 는 비웠을 때 쓰는 값의 안내("자동 — 근거 이름 n%", 셈은 cost)
   */
  raise?: SoftwareRaiseField
  /**
   * "연동 라이선스" 칸(03-decisions 13-351 ①) — 기능이 켜졌고 연결 정보가 있으며 기본 플랜만 있을 때만 화면이 넘긴다.
   * 플랜을 더하면 넘기지 않아 칸이 사라지고, 연결은 플랜 수정 칸에서 본다(13-351 ③)
   */
  seatSku?: SeatSkuChoiceDto | null
  /** 등록일 때 미리 채울 이름 — 원장에 없는 앱의 "새로 등록"(03-flows 47 · 리뷰 R-301) */
  prefill?: { name: string }
  /** 등록과 같은 요청으로 이을 원장에 없는 앱(같은 트랜잭션) */
  unlistedApp?: { provider: 'MICROSOFT'; appKey: string }
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [f, setF] = useState({
    name: software?.name ?? prefill?.name ?? '',
    vendor: software?.vendor ?? '',
    type: (software?.type ?? 'SAAS') as SoftwareType,
    note: software?.note ?? '',
    companyWide: software?.companyWide ?? false,
    raise: raise?.admin == null ? '' : String(raise.admin),
  })
  // 기본 플랜 칸 — 등록이면 늘, 수정이면 기본 플랜이 있을 때만
  const planShown = !software || defaultPlan !== undefined
  const seatShown = !software || defaultPlan?.seatTotal !== undefined
  const plan0 = {
    seatTotal: defaultPlan?.seatTotal == null ? '' : String(defaultPlan.seatTotal),
    unitPrice: defaultPlan?.unitPrice ?? '',
    currency: defaultPlan?.currency ?? 'KRW',
    unitPriceMonths: defaultPlan?.unitPriceMonths ?? PRICE_BASIS_DEFAULT,
  }
  const [dp, setDp] = useState(plan0)
  const seatNow = seatSkuNow(seatSku)
  const [seatPick, setSeatPick] = useState(seatNow)
  const seatShownHere = seatSku !== null && planShown && (software ? defaultPlan !== undefined : true)

  /** 기본 플랜의 칸 값 — 플랜 추가와 같은 꼴(빈 상한은 무제한, 단가를 비우면 통화 · 기준도 비움) */
  function planValues(): Record<string, unknown> {
    // 단가 · 시트 수는 표시 형식을 해석한다. 해석할 수 없으면 그대로 보내 api 가 거절한다(rulebook/03-service "숫자 입력의 해석")
    const unitPrice = readMoneyInput(dp.unitPrice, { currency: dp.currency }) || null
    return {
      ...(seatShown ? { seatTotal: readSeatInput(dp.seatTotal) } : {}),
      // 단가 칸이 받지 않는 통화가 이미 저장돼 있고 그대로 두었으면 통화를 보내지 않는다 — 저장된 통화는 바꾸지 않는다(13-176 ③, 리뷰 R-90 라)
      ...(showPrice ? {
        unitPrice, unitPriceMonths: unitPrice ? dp.unitPriceMonths : null,
        ...(software && unitPrice && dp.currency === defaultPlan?.currency && !isPriceCurrency(dp.currency) ? {} : { currency: unitPrice ? dp.currency : null }),
      } : {}),
    }
  }
  const planChanged = JSON.stringify(dp) !== JSON.stringify(plan0)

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
      // 칸을 보인 때만 보낸다 — 보내지 않으면 서버가 그대로 둔다. 비우면 null(자동)
      ...(raise ? { expectedRaisePct: f.raise.trim() === '' ? null : f.raise.trim() } : {}),
      ...(software ? { version: software.version } : { defaultPlan: { seatTotal: null, unitPrice: null, currency: null, ...planValues() } }),
      ...(!software && unlistedApp ? { unlistedApp } : {}),
    }
    const res = await fetch(
      software ? `/api/account/software/${software.id}` : '/api/account/software',
      {
        method: software ? 'PATCH' : 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      },
    )
    if (!res.ok) {
      setBusy(false)
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    // 수정 — 기본 플랜 칸을 고쳤으면 그 플랜도 고친다(플랜 수정과 같은 요청 · 같은 검사)
    if (software && defaultPlan && planChanged) {
      const pr = await fetch(`/api/account/plans/${defaultPlan.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: defaultPlan.version, ...planValues() }),
      })
      if (!pr.ok) {
        setBusy(false)
        const j = await pr.json().catch(() => ({ message: ko.failed }))
        setError(ko.defaultPlanFailed(j.message ?? ko.failed))
        router.refresh()
        return
      }
    }
    // 연동 라이선스 — 기본 플랜에 플랜 수정과 같은 요청으로 저장한다(저장 경로는 하나, 13-351). 바뀌었을 때만
    if (seatShownHere && seatPick !== seatNow) {
      const planId = software ? defaultPlan!.id : ((await res.json().catch(() => null)) as { defaultPlanId?: string } | null)?.defaultPlanId
      const failed = planId ? await saveSeatSku(planId, seatPick) : ko.failed
      if (failed) {
        setBusy(false)
        setError(failed)
        router.refresh()
        return
      }
    }
    setBusy(false)
    if (!software) {
      setSeatPick(seatNow)
      setF({ name: '', vendor: '', type: 'SAAS', note: '', companyWide: false, raise: '' })
      setDp(plan0)
    }
    formSaved()
    onDone?.()
    router.refresh()
  }

  return (
    <form className="inline-form" onSubmit={submit}>
      <FormGuard />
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
      {/* 내년 예상 인상률(%) — 금액을 볼 때만(screens "다른 화면에 더하는 칸", 03-decisions 13-189). 비우면 자동 — 안내에 근거와 값 */}
      {raise && (
        <div>
          <label htmlFor="sw-raise">{ko.raiseLabel}</label>
          <input
            id="sw-raise" inputMode="decimal" autoComplete="off" maxLength={6} value={f.raise} placeholder={raise.autoText}
            onChange={(e) => setF({ ...f, raise: e.target.value })}
          />
        </div>
      )}
      {/* 기본 플랜 — 플랜을 따로 두지 않아도 좌석 상한 · 단가로 센다(13-123). 플랜을 더하면 이 칸은 플랜 요약 표의 "기본 플랜" 줄로 간다 */}
      {planShown && (seatShown || showPrice || seatShownHere) && (
        <fieldset className="plan-form software-form__plan" aria-describedby="sw-plan-help">
          <legend>{ko.defaultPlanLegend}</legend>
          <p id="sw-plan-help" className="form-help">{ko.defaultPlanHelp}</p>
          {seatShown && (
            <div className="plan-form__field">
              <label htmlFor="sw-plan-seats">{ko.seatCap}</label>
              <input
                id="sw-plan-seats" inputMode="numeric" autoComplete="off" value={dp.seatTotal} placeholder={ko.seatUnlimited}
                aria-describedby="sw-plan-seats-help" onChange={(e) => setDp({ ...dp, seatTotal: e.target.value })}
              />
              <small id="sw-plan-seats-help">{ko.seatEmptyHelp}</small>
            </div>
          )}
          {showPrice && (
            <PlanPriceFields
              idPrefix="sw-plan" value={dp}
              onChange={(v: PlanPriceValues) => setDp({ ...dp, ...v })}
            />
          )}
          {seatShownHere && <SeatSkuSelect id="sw-plan-seat-sku" dto={seatSku!} value={seatPick} onChange={setSeatPick} disabled={busy} />}
        </fieldset>
      )}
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
