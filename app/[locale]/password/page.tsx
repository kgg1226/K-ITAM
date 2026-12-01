'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { authText } from '@/core/locales/ko'
import { retryAfterOf, useRetryWait } from '@/core/ui/use-retry-wait'
import { PASSWORD_MIN_LENGTH, isShortPassword } from '@/core/domain/access/password'

export default function PasswordPage() {
  const [current, setCurrent] = useState('')
  const [next, setNext] = useState('')
  const [again, setAgain] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  /** 비밀번호는 바뀌었고 마무리만 남은 상태. 이때는 비밀번호를 다시 묻지 않는다. */
  const [changed, setChanged] = useState(false)
  const wait = useRetryWait()

  /** 마무리 처리만 다시 시도한다. */
  async function finish() {
    setBusy(true); setError('')
    const done = await fetch('/api/me/password-changed', { method: 'POST' }).catch(() => null)
    setBusy(false)
    if (!done?.ok) { setError('아직 마무리되지 않았습니다. 잠시 뒤 다시 누르십시오.'); return }
    window.location.assign('/ko')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (next !== again) { setError('새 비밀번호가 서로 다릅니다.'); return }
    // 시연 모드에서도 12자 그대로다 — 길이 예외는 로그인 하나뿐(03-decisions 13-76)
    if (isShortPassword(next)) { setError(`비밀번호는 ${PASSWORD_MIN_LENGTH}자 이상이어야 합니다.`); return }
    setBusy(true)
    setError('')
    // 속도 제한(10초 3회, 03-flows 1)의 남은 초는 헤더에만 있다.
    let retry: number | null = null
    const res = await authClient.changePassword({
      currentPassword: current,
      newPassword: next,
      revokeOtherSessions: true,
    }, {
      onError(ctx) { if (ctx.response.status === 429) retry = retryAfterOf(ctx.response) },
    })
    if (res.error) {
      setBusy(false)
      if (retry !== null) { wait.waitFor(retry); return }
      setError(authText.wrongCurrentPassword)
      return
    }

    // **여기서부터 비밀번호는 이미 바뀌었다.** 강제 플래그를 끄지 못하면 새 비밀번호로
    // 들어와도 이 화면에 머문다 — 응답을 확인하지 않아 그 상태가 조용히 생겼다(07-pitfalls 47).
    // 실패하면 그 사실을 말하고 다시 누를 수 있게 둔다. 비밀번호를 또 바꾸게 하지 않는다.
    const done = await fetch('/api/me/password-changed', { method: 'POST' }).catch(() => null)
    setBusy(false)
    if (!done?.ok) {
      setChanged(true)
      setError('비밀번호는 바뀌었으나 마무리 처리가 되지 않았습니다. 아래 버튼을 다시 누르십시오.')
      return
    }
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

        <label htmlFor="new">새 비밀번호 ({PASSWORD_MIN_LENGTH}자 이상)</label>
        <input id="new" type="password" value={next} autoComplete="new-password"
          onChange={(e) => setNext(e.target.value)} required />

        <label htmlFor="again">새 비밀번호 확인</label>
        <input id="again" type="password" value={again} autoComplete="new-password"
          onChange={(e) => setAgain(e.target.value)} required />

        {wait.left > 0 ? <p role="alert">{authText.tooMany(wait.left)}</p> : error && <p role="alert">{error}</p>}
        {changed ? (
          <button type="button" className="btn btn--primary" onClick={finish} disabled={busy}>
            {busy ? '처리 중' : '마무리하고 들어가기'}
          </button>
        ) : (
          <button type="submit" className="btn btn--primary" disabled={busy || wait.left > 0}>
            {busy ? '변경 중' : wait.left > 0 ? authText.waitButton(wait.left) : '변경'}
          </button>
        )}
      </form>
    </main>
  )
}
