'use client'

import { useState } from 'react'
import { amount } from '@/core/domain/money-view'
import { readMoneyInput } from '@/core/domain/money-input'
import {
  PRICE_BASIS_OTHER, monthlyUnitPrice, priceBasisKind, type PriceBasisKind,
} from '@/core/domain/plan-price'
import { PRICE_CURRENCIES, isPriceCurrency } from '@/core/domain/price-currency'
import { ko } from '../locales/ko'

export type PlanPriceValues = { unitPrice: string; currency: string; unitPriceMonths: number }

/**
 * 좌석당 단가 · 통화 · 단가 기준 · 월로 환산(03-decisions 13-66 · 13-74, 리뷰 R-38). 플랜 추가 · 수정 칸과 소프트웨어 등록 · 수정 칸의
 * 기본 플랜(13-123)이 이 조각 하나를 쓴다 — 두 칸의 단가 규칙이 갈라지지 않게.
 *
 * - **단가 기준** — 그 단가가 몇 달 치인가. 월 · 연 · 기타(분기 · 반기 · 2년 … 10년). 고르면 "월로 환산" 이 바로 바뀐다.
 *   셈은 `core/domain/plan-price.ts` 하나다(요약 표의 "좌석당 월 단가" 와 같은 함수).
 * - 단가를 넣으면 비용을 좌석 × 단가로 센다 — 그 플랜을 덮는 계약은 비교에만 쓴다(13-121 · 13-122). 도움말이 이것을 적는다.
 * - 보일지(`software.planPrice`)는 부르는 쪽이 정한다 — 숨김이면 이 조각을 그리지 않는다.
 * - 한 화면에 두 벌이 뜰 수 있어(소프트웨어 수정 칸과 플랜 칸) `idPrefix` 로 id 를 가른다.
 */
export function PlanPriceFields({ idPrefix, value, onChange }: {
  idPrefix: string
  value: PlanPriceValues
  onChange: (v: PlanPriceValues) => void
}) {
  // "기타" 를 눌렀을 때 고르기 칸이 처음 가리킬 값 — 고쳐 둔 값이 기타면 그것, 아니면 분기
  const [other, setOther] = useState(priceBasisKind(value.unitPriceMonths) === 'OTHER' ? value.unitPriceMonths : PRICE_BASIS_OTHER[0]!)
  // 처음 연 값이 단가 칸이 받지 않는 통화(예전에 받은 "ABC" 등)면 그 통화 — 고르기 칸에 한 줄로 남긴다
  const [legacy] = useState(value.currency && !isPriceCurrency(value.currency) ? value.currency : null)
  const kind = priceBasisKind(value.unitPriceMonths)
  // 환산 줄도 저장 요청과 같은 해석을 쓴다(rulebook/03-service "숫자 입력의 해석") — 붙여 넣은 `$1,200.00` 도 바로 환산한다
  const priceText = readMoneyInput(value.unitPrice, { currency: value.currency || null })
  const hasPrice = priceText !== ''
  const monthly = hasPrice ? monthlyUnitPrice(priceText, value.unitPriceMonths) : null
  const id = (k: string) => `${idPrefix}-${k}`

  function pickKind(k: PriceBasisKind) {
    onChange({ ...value, unitPriceMonths: k === 'MONTH' ? 1 : k === 'YEAR' ? 12 : other })
  }

  return (
    <>
      <div className="plan-form__pair">
        <div className="plan-form__field">
          <label htmlFor={id('price')}>{ko.unitPrice}</label>
          <input
            id={id('price')} inputMode="decimal" autoComplete="off" value={value.unitPrice} aria-describedby={id('price-help')}
            onChange={(e) => onChange({ ...value, unitPrice: e.target.value })}
          />
          <small id={id('price-help')}>{ko.unitPriceHelp}</small>
        </div>
        {/* 통화는 고르기 칸 — KRW 와 고시를 받아오는 통화만(03-decisions 13-176 ③, 리뷰 R-90 라, Modern Web Guidance "forms").
            이미 저장된 다른 통화는 그대로 두고 고를 수 있게 한 줄 더 둔다 — 바꾸지 않으면 보내지 않는다(rules `planBody`) */}
        <div className="plan-form__field plan-form__field--cur">
          <label htmlFor={id('cur')}>{ko.currency}</label>
          <select
            id={id('cur')} value={value.currency} aria-describedby={legacy && value.currency === legacy ? id('cur-help') : undefined}
            onChange={(e) => onChange({ ...value, currency: e.target.value })}
          >
            {legacy && <option value={legacy}>{legacy}</option>}
            {PRICE_CURRENCIES.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          {legacy && value.currency === legacy && <small id={id('cur-help')}>{ko.currencyNoFx}</small>}
        </div>
      </div>
      {/* 서로 배타인 셋은 늘 보이는 라디오로 — 기타만 고르기 칸을 연다(Modern Web Guidance "forms") */}
      <fieldset className="plan-form__basis">
        <legend>{ko.priceBasis}</legend>
        <div className="plan-form__radios">
          {([['MONTH', ko.basisMonth], ['YEAR', ko.basisYear], ['OTHER', ko.basisOther]] as const).map(([k, label]) => (
            <span key={k} className="plan-form__radio">
              <input type="radio" id={id(`basis-${k}`)} name={id('basis')} checked={kind === k} onChange={() => pickKind(k)} />
              <label htmlFor={id(`basis-${k}`)}>{label}</label>
            </span>
          ))}
          {kind === 'OTHER' && (
            <select
              aria-label={ko.basisOtherPick} value={value.unitPriceMonths}
              onChange={(e) => { const m = Number(e.target.value); setOther(m); onChange({ ...value, unitPriceMonths: m }) }}
            >
              {PRICE_BASIS_OTHER.map((m) => <option key={m} value={m}>{ko.basisName(m)}</option>)}
            </select>
          )}
        </div>
        <small>{ko.basisOtherHelp}</small>
      </fieldset>
      <p className="plan-form__monthly">
        {/* 단가를 비우면 줄이 "월간 비용 —"(03-decisions 13-222 ②), 적으면 지금대로 "월로 환산 ₩n" */}
        <span>{monthly === null ? ko.monthlyNone : ko.monthly}</span>
        {/* 단가 · 기준을 고치면 바로 바뀐다(13-66). 글자를 칠 때마다 읽어 주지 않게 output 은 조용히 둔다 */}
        <output htmlFor={`${id('price')} ${id('basis-MONTH')} ${id('basis-YEAR')} ${id('basis-OTHER')}`} aria-live="off">
          {monthly === null
            ? '—'
            : <><b className="num">{amount(monthly, value.currency || null)}</b> <span className="num">{ko.monthlyCalc(amount(priceText, value.currency || null), value.unitPriceMonths)}</span></>}
        </output>
      </p>
    </>
  )
}
