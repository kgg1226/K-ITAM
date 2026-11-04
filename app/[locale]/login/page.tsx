'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { signIn } from '@/lib/auth-client'

export default function LoginPage() {
  const router = useRouter()
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true)
    setError('')
    const res = await signIn.email({ email, password })
    setBusy(false)
    if (res.error) {
      setError('아이디 또는 비밀번호가 올바르지 않습니다.')
      return
    }
    router.push('/ko')
  }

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

        {error && <p role="alert">{error}</p>}
        <button type="submit" disabled={busy}>{busy ? '확인 중' : '로그인'}</button>
      </form>
    </main>
  )
}
