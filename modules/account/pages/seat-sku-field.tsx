'use client'

import type { SeatSkuChoiceDto } from '../dto'
import { ko } from '../locales/ko'

/**
 * "연동 라이선스" 선택 칸(screens "업무 도구 연동 라이선스", 03-decisions 13-349 ④ · 13-351). 플랜 수정과
 * 소프트웨어 등록 · 수정 창(기본 플랜만 있을 때)이 같은 칸 · 같은 저장 요청을 쓴다 — 저장 경로는 하나다.
 * 값은 "공급자|SKU 키", 빈 값이 "연결 안 함". 다른 플랜에 연결된 라이선스는 비활성 · `title` 에 그 플랜 이름.
 */
export function seatSkuNow(dto: SeatSkuChoiceDto | null | undefined): string {
  if (!dto?.current) return ''
  const o = dto.options.find((x) => x.skuKey === dto.current && x.takenBy === null)
  return o ? `${o.provider}|${o.skuKey}` : ''
}

export function SeatSkuSelect({ id, dto, value, onChange, disabled }: {
  id: string
  dto: SeatSkuChoiceDto
  value: string
  onChange: (v: string) => void
  disabled?: boolean
}) {
  return (
    <div className="plan-form__field">
      <label htmlFor={id}>{ko.seatSkuLabel}</label>
      <select id={id} value={value} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
        <option value="">{ko.seatSkuNone}</option>
        {dto.options.map((o) => (
          <option key={`${o.provider}|${o.skuKey}`} value={`${o.provider}|${o.skuKey}`} disabled={o.takenBy !== null}
            title={o.takenBy ? ko.seatSkuTaken(o.takenBy) : o.code}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  )
}

/** 플랜의 연동 라이선스를 저장한다(한 SKU 한 플랜 검사는 서버). 실패면 보일 말, 성공이면 null */
export async function saveSeatSku(planId: string, pick: string): Promise<string | null> {
  const [provider, skuKey] = pick ? pick.split('|') : [null, null]
  const r = await fetch('/api/account/seat-sync/plan-sku', {
    method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ planId, provider, skuKey }),
  }).catch(() => null)
  if (r?.ok) return null
  const j = await r?.json().catch(() => null) as { message?: string } | null
  return j?.message ?? ko.failed
}
