'use client'

import { useId, useState } from 'react'
import { useRouter } from 'next/navigation'
import { focusRegionTitle } from '@/core/ui/focus-region'
import type { LeaveAssetDto } from '../dto'
import { ko } from '../locales/ko'
import { sendAction } from './action-send'

/**
 * 퇴사 정리 상자의 "회수 접수" 한 줄(리뷰 R-68) — 자산 상세의 동작 단추와 같은 요청(`sendAction`)을 한 건 보낸다. 권한 · 전이표는 api 가
 * 다시 본다. 되면 상자를 다시 그리고(줄이 빠진다) 초점을 상자 제목으로 옮긴다 — 사라질 단추에 초점을 두지 않는다.
 * 이름은 "회수 접수 {자산번호}"(`aria-labelledby` 로 줄의 자산번호를 잇는다) — 같은 단추가 여러 줄에 있어도 가려 들린다.
 */
export function LeaveAssetButton({ assetId, send, labelledBy }: {
  assetId: string
  send: NonNullable<LeaveAssetDto['send']>
  /** 줄의 자산번호 링크 id */
  labelledBy: string
}) {
  const router = useRouter()
  const id = useId()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function go(e: React.MouseEvent<HTMLButtonElement>) {
    const at = e.currentTarget
    setBusy(true); setError('')
    const r = await sendAction(assetId, send)
    setBusy(false)
    if (!r.ok) { setError(r.message); return }
    focusRegionTitle(at)
    router.refresh()
  }

  return (
    <>
      <button id={id} type="button" className="btn btn--sm" aria-labelledby={`${id} ${labelledBy}`} disabled={busy} onClick={go}>
        {ko.action.RETURN}
      </button>
      {error && <span className="field-error" role="alert">{error}</span>}
    </>
  )
}
