'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { publicText } from '@/core/locales/ko'
import { ko } from '../locales/ko'

/**
 * 외부 공개 후보 줄(03-flows 42 "확인 · 아님", 03-decisions 13-319 ② · 리뷰 R-271).
 * 목록 이름 칸 둘째 줄과 상세 근거 줄 아래에 같은 꼴로 그린다 — "외부 공개 후보 · IP" + [확인] [아님].
 * 버튼은 자산을 고칠 수 있는 사람(`canAct`)에게만. 답하면 서버가 다시 그린다(태그가 붙거나 줄이 사라짐). 실패하면 까닭 한 줄.
 */
export function PublicCandidateLine({ assetId, ip, canAct }: { assetId: string; ip: string; canAct: boolean }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function answer(decision: 'CONFIRM' | 'DISMISS') {
    setBusy(true); setError('')
    const res = await fetch(`/api/lifecycle/assets/${assetId}/public-candidate`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ip, decision }),
    })
    setBusy(false)
    if (!res.ok) {
      setError((await res.json().catch(() => null))?.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  return (
    <span className="public-candidate">
      <small className="public-candidate__text">{publicText.candidate(ip)}</small>
      {canAct && (
        <>
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void answer('CONFIRM')}>{publicText.confirm}</button>
          <button type="button" className="btn btn--sm" disabled={busy} onClick={() => void answer('DISMISS')}>{publicText.dismiss}</button>
        </>
      )}
      {error && <small className="asset-form__error" role="alert">{error}</small>}
    </span>
  )
}
