'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * 시작 순서 "숨기기"(flows/core-common 49 "숨기기", 리뷰 R-342) — 본인의 닫아 둔 안내(`user_pref.dismissedGuides`)에 열쇠를 넣는다.
 * 기존 창구 `/api/settings/guides` 를 그대로 쓰고, 일반 설정 › 화면 안내의 "모두 다시 보기" 로 돌아온다. 숨긴 뒤 화면을 다시 그려 기존 카드가 보인다
 */
export function StartOrderHide({ guideKey, label, failed }: { guideKey: string; label: string; failed: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function hide() {
    setBusy(true)
    setError('')
    const res = await fetch('/api/settings/guides', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: guideKey }),
    })
    setBusy(false)
    if (!res.ok) { setError(failed); return }
    router.refresh()
  }

  return (
    <>
      <button type="button" className="start-order__hide" disabled={busy} onClick={hide}>{label}</button>
      {error && <p className="field-error start-order__error" role="alert">{error}</p>}
    </>
  )
}
