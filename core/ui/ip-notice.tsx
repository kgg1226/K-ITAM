'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'

/**
 * IP 제한 설정 권유 띠(03-flows 2). 시스템 운영자에게 IP 제한이 꺼져 있을 때만 레이아웃이 그린다.
 * 설정 화면 주소는 레이아웃이 메뉴에서 찾아 넘긴다 — core 가 모듈을 import 하지 않게(규칙 4).
 */
export function IpNotice({ href }: { href: string }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)

  async function mute() {
    setBusy(true)
    await fetch('/api/me/ip-notice', { method: 'POST' })
    await router.refresh()
    setBusy(false)
  }

  return (
    <div className="band band--info" role="note">
      <div>
        <b>시스템 운영자 계정에 IP 제한이 꺼져 있습니다.</b>
        <p>허용한 곳에서만 시스템 운영자로 접속하게 하면 비밀번호가 새도 밖에서 들어올 수 없습니다.</p>
      </div>
      <div className="band__actions">
        <a className="btn btn--primary" href={href}>IP 제한 설정</a>
        <button type="button" className="btn" disabled={busy} onClick={mute}>30일 동안 보지 않기</button>
      </div>
    </div>
  )
}
