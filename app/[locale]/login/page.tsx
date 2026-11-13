'use client'

import { useState } from 'react'
import { signIn } from '@/lib/auth-client'
import { authText } from '@/core/locales/ko'
import { retryAfterOf, useRetryWait } from '@/core/ui/use-retry-wait'

export default function LoginPage() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const wait = useRetryWait()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    // 429 의 남은 초는 헤더에만 있다. 오류 객체에 담기지 않으므로 응답을 직접 본다.
    let retry: number | null = null
    const res = await signIn.email({ email, password }, {
      onError(ctx) { if (ctx.response.status === 429) retry = retryAfterOf(ctx.response) },
    })
    setBusy(false)
    if (res.error) {
      // 속도 제한(10초 1회, 03-flows 1). 남은 초를 세어 보여 주고 그동안 버튼을 막는다.
      if (retry !== null) { wait.waitFor(retry); return }
      // 비밀번호가 맞았지만 목록 밖의 시스템 운영자. 비밀번호를 아는 사람에게만 보이는 문구다.
      setError(res.error.status === 403 ? authText.denied : authText.wrongCredentials)
      return
    }
    // 세션 쿠키가 막 생겼으므로 라우터 캐시를 믿지 않고 통째로 다시 불러온다.
    window.location.assign('/ko')
  }

  const waiting = wait.left > 0

  return (
    <main className="login">
      <h1>자산 원장</h1>
      <form onSubmit={submit}>
        <label htmlFor="email">아이디</label>
        <input id="email" type="email" value={email} autoComplete="username"
          onChange={(e) => setEmail(e.target.value)} required />

        <label htmlFor="password">비밀번호</label>
        <input id="password" type="password" value={password} autoComplete="current-password"
          onChange={(e) => setPassword(e.target.value)} required />

        {waiting ? <p role="alert">{authText.tooMany(wait.left)}</p>
          : error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy || waiting}>
          {busy ? '확인 중' : waiting ? authText.waitButton(wait.left) : '로그인'}
        </button>
      </form>
    </main>
  )
}
