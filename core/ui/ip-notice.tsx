'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ipNoticeText as t } from '@/core/locales/ko'

/**
 * IP 제한 안내 띠(03-flows 2 "설정 권유", 03-decisions ⑩ S-14, 시안 Ex01). **대시보드에만** 그린다 — 대시보드가 제한을 맡는 사람이고
 * 제한이 꺼져 있고 그 사람이 닫지 않았을 때만 넘긴다(`shouldSuggestIpGuard`).
 * "표시하지 않기" 는 그 사람의 화면 안내에 열쇠(`guideKey`)를 넣는다 — 일반 설정 › 화면 안내의 "IP 제한 안내" 에서 다시 켠다.
 * 설정 화면 주소 · 열쇠는 서버가 넘긴다 — core 가 모듈을 import 하지 않게(규칙 4), 이 조각이 DB 쪽 파일을 부르지 않게.
 */
export function IpNotice({ href, guideKey }: { href: string; guideKey: string }) {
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
    if (!res.ok) { setError(t.failed); return }
    router.refresh()
  }

  return (
    <div className="ip-notice">
      <div className="band band--info" role="note">
        <div>
          <b>{t.title}</b>
          <p>{t.body}</p>
        </div>
        <div className="band__actions">
          <a className="btn btn--primary" href={href}>{t.go}</a>
          <button type="button" className="btn" disabled={busy} onClick={hide}>{t.hide}</button>
        </div>
      </div>
      <p className="ip-notice__again">{t.again}</p>
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
  )
}
