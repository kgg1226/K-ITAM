'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

/**
 * 자산 상세 "끝나는 날" 구획의 **교체 안 함** 체크(screens "다른 화면에 더하는 칸", 03-decisions 13-187, 리뷰 R-99).
 * 누르면 바로 저장한다 — 실패하면 체크를 되돌리고 까닭을 보인다. 고칠 수 없는 사람(조회만 · 폐기한 자산)에게는 막힌 체크로 보인다.
 * 저장하면 "저장했습니다." 를 읽어 준다. 뜻("내용연수가 끝나도 다시 사지 않습니다 …")은 화면 글로 그리지 않고 체크 칸 이름표의 `title` 로만
 * 둔다(03-decisions 13-247 · 리뷰 R-183).
 */
export function NoReplaceCheck({ assetId, version, checked, canEdit }: { assetId: string; version: number; checked: boolean; canEdit: boolean }) {
  const router = useRouter()
  const [on, setOn] = useState(checked)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  async function change(next: boolean) {
    setOn(next); setBusy(true); setError(''); setDone(false)
    const res = await fetch(`/api/lifecycle/assets/${assetId}/no-replace`, {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version, noReplace: next }),
    })
    setBusy(false)
    if (!res.ok) {
      setOn(!next)
      setError((await res.json().catch(() => null))?.message ?? ko.failed)
      return
    }
    setDone(true)
    router.refresh()
  }

  return (
    <div className="end-dates__check">
      <label className="inline-check" title={ko.noReplaceHelp}>
        <input type="checkbox" checked={on} disabled={!canEdit || busy}
          onChange={(e) => void change(e.target.checked)} />
        {ko.noReplace}
      </label>
      {/* 저장 결과를 읽어 준다(Modern Web Guidance "forms" — 비동기 저장 결과는 role="status") */}
      <p className="end-dates__help" role="status">{done ? ko.noReplaceSaved : ''}</p>
      {error && <p className="asset-form__error" role="alert">{error}</p>}
    </div>
  )
}
