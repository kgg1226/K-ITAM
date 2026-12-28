'use client'

import { useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { MoreMenu } from '@/core/ui/more-menu'
import { ko } from '../locales/ko'

/**
 * 판정 대기 행의 ⋯ — 훈련 ↔ 실제 변경(03-flows 8 "훈련 ↔ 실제 변경의 처리", 13-368 ⑤ · 리뷰 R-289). 판정 권한 · 기능이 켜졌을 때만 그린다.
 * 훈련 행은 "실제 사고로 변경"(자산이 없으면 흐림 + title), 분실 의심 행은 "훈련으로 변경". 누르면 사유 칸 하나인 작은 창(제목 = 메뉴 이름) —
 * 실제 → 훈련은 사유 필수, 훈련 → 실제는 선택. 확인 창은 따로 없다
 */
export function DrillSwitch(props:
  | { to: 'real'; drillId: string; version: number; hasAsset: boolean }
  | { to: 'drill'; assetId: string; version: number },
) {
  const router = useRouter()
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const toReal = props.to === 'real'
  const title = toReal ? ko.drill.toReal : ko.drill.toDrill
  const needReason = !toReal

  function open() {
    setReason(''); setError('')
    ref.current?.showModal()
  }

  async function send(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const res = props.to === 'real'
      ? await fetch(`/api/loss/drills/${props.drillId}/real`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ version: props.version, reason: reason.trim() || null }),
        })
      : await fetch('/api/loss/drills/from-real', {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ assetId: props.assetId, version: props.version, reason }),
        })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    ref.current?.close()
    await router.refresh()
    setBusy(false)
  }

  const disabled = props.to === 'real' && !props.hasAsset
  return (
    <div className="incidents__switch">
      <MoreMenu
        buttonClass="btn btn--sm more__btn"
        items={[{ label: title, onSelect: open, disabled, ...(disabled ? { title: ko.drill.toRealNoAsset } : {}) }]}
      />
      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-t`}>
        <h2 id={`${id}-t`} className="log-review__dialog-title">{title}</h2>
        <form onSubmit={send}>
          <label className="log-review__field">
            {needReason ? ko.drill.switchReason : ko.drill.switchReasonOptional}
            <input
              className="input" value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200}
              required={needReason} autoFocus
            />
          </label>
          {error && <p role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.drill.switchCancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy || (needReason && reason.trim() === '')}>{ko.drill.switchSubmit}</button>
          </div>
        </form>
      </dialog>
    </div>
  )
}
