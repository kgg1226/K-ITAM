'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'

export default function PasswordPage() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (next !== again) { setError('새 비밀번호가 서로 다릅니다.'); return }
    if (next.length < 12) { setError('비밀번호는 12자 이상이어야 합니다.'); return }
    setBusy(true)
    setError('')
    const res = await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      revokeOtherSessions: true,
    })
    setBusy(false)
    if (res.error) { setError('현재 비밀번호가 올바르지 않습니다.'); return }
    await fetch('/api/me/password-changed', { method: 'POST' })
    // 클라이언트 라우터 캐시에는 조금 전 /ko 요청이 변경 화면으로 돌려보내진 결과가 남아 있다.
    // router.push 는 그 캐시를 재생해 제자리에 머문다. 인증 상태가 바뀐 직후에는 캐시를 믿지 않고
    // 통째로 다시 불러온다.
    window.location.assign('/ko')
  }

  return (
    <main className="pw">
      <h1>비밀번호 변경</h1>
      <p>최초 로그인입니다. 비밀번호를 바꿔야 다음으로 넘어갑니다.</p>
      <form onSubmit={submit}>
        <label htmlFor="cur">현재 비밀번호</label>
        <input id="cur" type="password" value={current} autoComplete="current-password"
          onChange={(e) => setCurrent(e.target.value)} required />

        <label htmlFor="new">새 비밀번호 (12자 이상)</label>
        <input id="new" type="password" value={next} autoComplete="new-password"
          onChange={(e) => setNext(e.target.value)} required />

        <label htmlFor="again">새 비밀번호 확인</label>
        <input id="again" type="password" value={again} autoComplete="new-password"
          onChange={(e) => setAgain(e.target.value)} required />

        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? '변경 중' : '변경'}</button>
      </form>
    </main>
  )
}
