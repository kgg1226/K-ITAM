'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { SeatSkuChoiceDto, SoftwareDto } from '../dto'
import { ko } from '../locales/ko'
import { SoftwareForm, type SoftwareRaiseField } from './software-form'

/**
 * 상세 머리 아래에 열리는 소프트웨어 수정 · 삭제 칸(03-decisions 13-35). 머리의 더 보기(⋯)가 주소를 `?edit=1` · `?do=delete` 로
 * 바꾸면 화면이 이 칸을 그 일로 연다 — 임직원 상세의 `?edit=` · `?do=` 와 같은 꼴이다. 닫기는 `closeHref`(주소에서 그 값을 뺀 화면).
 * 고치기는 `software` 수정, 지우기는 `software` 삭제다(05-questions U3-9) — 권한이 없으면 화면이 이 칸을 열지 않는다.
 * 지우는 것은 계정과 계약이 없을 때만 된다(서버가 막는다).
 */
export function SoftwareEdit({ software, mode, closeHref, listHref, raise, seatSku = null }: {
  software: SoftwareDto
  /** "연동 라이선스" 칸 값 — 기본 플랜만 있을 때만 화면이 넘긴다(13-351, `softwareSeatSkuOf`) */
  seatSku?: SeatSkuChoiceDto | null
  /** 내년 예상 인상률 칸 — 금액을 볼 때만 cost 가 넘긴다(리뷰 R-101) */
  raise?: SoftwareRaiseField
  mode: 'edit' | 'delete'
  closeHref: string
  /** 지운 뒤 갈 곳 — 소프트웨어 목록 */
  listHref: string
}) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function remove() {
    setBusy(true)
    setError('')
    const res = await fetch(`/api/account/software/${software.id}`, { method: 'DELETE' })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.push(listHref)
    router.refresh()
  }

  return (
    <section className="card software-edit" aria-label={mode === 'edit' ? ko.editSoftware : ko.deleteSoftware}>
      {mode === 'edit' ? (
        <>
          <h2>{ko.editSoftware}</h2>
          {/* 기본 플랜이 남아 있으면 그 상한 · 단가도 이 칸에서 고친다(03-decisions 13-123, 리뷰 R-38) */}
          <SoftwareForm
            software={software} showPrice={software.can.seePlanPrice} defaultPlan={software.plans.find((p) => p.isDefault)} raise={raise} seatSku={seatSku}
            onDone={() => router.push(closeHref, { scroll: false })}
          />
        </>
      ) : (
        <div className="contract__confirm">
          <p>{ko.deleteSoftwareHelp}</p>
          <div className="contract__actions-row">
            <button type="button" className="btn btn--danger" disabled={busy} onClick={remove}>
              {ko.remove}
            </button>
            <Link className="btn" href={closeHref} scroll={false} data-leave-ok>{ko.cancel}</Link>
          </div>
        </div>
      )}
      {error && <p className="field-error">{error}</p>}
    </section>
  )
}
