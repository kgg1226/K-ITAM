'use client'

import { useState } from 'react'
import { authText, deviceRegisterText } from '@/core/locales/ko'
import { CODE_LENGTH, DEVICE_CODE_INVALID, normalizeCode } from '@/core/domain/access/multi-device'
import { registerThisDevice } from '@/core/ui/device-key'
import { forgetLists } from '@/core/ui/list-return'

/**
 * 기기 등록(screens "기기 등록", 13-348 ④). 로그인과 같은 카드 — 머리 · 폭 · 칸 높이 그대로. 코드를 넣고 [등록] 을 누르면
 * 브라우저가 기기 등록 키와 패스키를 만들고(패스키 창), 맞으면 바로 대시보드로 간다. 붙임표는 무시하고 소문자는 대문자로 읽는다.
 */
export function DeviceRegisterForm({ companyName }: { companyName: string }) {
  const [code, setCode] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    const c = normalizeCode(code)
    if (c.length !== CODE_LENGTH) { setError(authText.deviceCodeInvalid); return }
    setBusy(true)
    setError('')
    const r = await registerThisDevice(c)
    if (r.ok) { window.location.assign('/ko'); return }
    setBusy(false)
    if (r.cancelled) { setError(authText.passkeyCancelled); return }
    if (r.status === 404 || r.status === 401 || (r.status === 403 && r.code !== DEVICE_CODE_INVALID)) {
      // 비밀번호 단계가 끝났다(10분) — 로그인부터 다시
      window.location.assign('/ko/login')
      return
    }
    setError(authText.deviceCodeInvalid)
  }

  /** 로그아웃 — 비밀번호 단계 쿠키를 지우고 로그인 화면으로 */
  async function signOut() {
    await fetch('/api/access/device-step', { method: 'DELETE', credentials: 'same-origin' }).catch(() => undefined)
    forgetLists()
    window.location.assign('/ko/login')
  }

  return (
    <main className="login">
      <div className="login__card">
        <div className="login__head">
          <span className="login__mark" aria-hidden="true">K</span>
          <div>
            <h1>K-ITAM</h1>
            {companyName && <p className="login__company">{companyName}</p>}
          </div>
        </div>
        <p className="login__hint">{deviceRegisterText.hint}</p>
        {error && <p role="alert" className="login__notice">{error}</p>}
        <form onSubmit={submit} noValidate>
          <div className="login__field">
            <label htmlFor="device-code">{deviceRegisterText.code}</label>
            <input id="device-code" className="login__code" value={code} autoComplete="one-time-code" spellCheck={false}
              autoCapitalize="characters" inputMode="text" maxLength={CODE_LENGTH + 1} required
              aria-invalid={error === authText.deviceCodeInvalid ? true : false}
              onChange={(e) => setCode(e.target.value)} />
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy}>{deviceRegisterText.submit}</button>
        </form>
        <button type="button" className="login__out" onClick={signOut}>{deviceRegisterText.signOut}</button>
      </div>
    </main>
  )
}
