'use client'

import { useState } from 'react'
import { authClient } from '@/lib/auth-client'
import { authText } from '@/core/locales/ko'
import { retryAfterOf, useRetryWait } from '@/core/ui/use-retry-wait'
import { COMMON_PASSWORD_CODE, SHORT_PASSWORD_CODE, isShortPassword } from '@/core/domain/access/password'

/**
 * 비밀번호 변경 입력(screens.md "비밀번호 변경"). 로그인과 같은 카드다(13-143). 강제 변경인지는 서버 화면이 세션에서 읽어 넘긴다 —
 * `mustChangePassword` 가 참일 때만 "최초 로그인입니다 …" 를 적는다. 프로필 메뉴로 스스로 들어온 사람에게 강제라고 말하지 않는다(리뷰 R-80 다).
 */
export function PasswordForm({ forced, minLength }: {
  forced: boolean
  /** 관리자가 정한 최소 길이(03-decisions 13-338) — 서버 화면이 설정에서 읽어 넘긴다. 안내 줄 숫자 · 오류 문구가 이 값을 따른다 */
  minLength: number
}) {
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
    if (!done?.ok) { setError(authText.finishPending); return }
    window.location.assign('/ko')
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (next !== again) { setError(authText.passwordMismatch); return }
    // 시연 모드에서도 설정값 그대로다 — 길이 예외는 로그인 하나뿐(03-decisions 13-76). 서버도 같은 값으로 다시 본다
    if (isShortPassword(next, minLength)) { setError(authText.shortPassword(minLength)); return }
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
      // 흔한 · 유출된 비밀번호는 서버가 저장할 때 판정한다(13-305) — 목록은 화면으로 보내지 않는다. 길이는 화면을 연 뒤 설정이 바뀌었을 때
      // 서버가 거절할 수 있다 — 그때는 서버가 적은 숫자(그때의 설정값) 그대로 보인다
      setError(res.error.code === COMMON_PASSWORD_CODE ? authText.commonPassword
        : res.error.code === SHORT_PASSWORD_CODE ? (res.error.message ?? authText.shortPassword(minLength))
        : authText.wrongCurrentPassword)
      return
    }

    // **여기서부터 비밀번호는 이미 바뀌었다.** 강제 플래그를 끄지 못하면 새 비밀번호로
    // 들어와도 이 화면에 머문다 — 응답을 확인하지 않아 그 상태가 조용히 생겼다(07-pitfalls 47).
    // 실패하면 그 사실을 말하고 다시 누를 수 있게 둔다. 비밀번호를 또 바꾸게 하지 않는다.
    const done = await fetch('/api/me/password-changed', { method: 'POST' }).catch(() => null)
    setBusy(false)
    if (!done?.ok) {
      setChanged(true)
      setError(authText.finishFailed)
      return
    }
    // 클라이언트 라우터 캐시에는 조금 전 /ko 요청이 변경 화면으로 돌려보내진 결과가 남아 있다.
    // router.push 는 그 캐시를 재생해 제자리에 머문다. 인증 상태가 바뀐 직후에는 캐시를 믿지 않고
    // 통째로 다시 불러온다.
    window.location.assign('/ko')
  }

  return (
    <div className="pw">
      <h1>{authText.passwordTitle}</h1>
      {forced && <p>{authText.mustChangePassword}</p>}
      <form onSubmit={submit}>
        <label htmlFor="cur">{authText.currentPassword}</label>
        <input id="cur" type="password" value={current} autoComplete="current-password"
          onChange={(e) => setCurrent(e.target.value)} required />

        <label htmlFor="new">{authText.newPassword(minLength)}</label>
        <input id="new" type="password" value={next} autoComplete="new-password"
          onChange={(e) => setNext(e.target.value)} required />

        <label htmlFor="again">{authText.newPasswordAgain}</label>
        <input id="again" type="password" value={again} autoComplete="new-password"
          onChange={(e) => setAgain(e.target.value)} required />

        {wait.left > 0 ? <p role="alert">{authText.tooMany(wait.left)}</p> : error && <p role="alert">{error}</p>}
        {changed ? (
          <button type="button" className="btn btn--primary" onClick={finish} disabled={busy}>
            {busy ? authText.finishBusy : authText.finishButton}
          </button>
        ) : (
          <button type="submit" className="btn btn--primary" disabled={busy || wait.left > 0}>
            {busy ? authText.changeBusy : wait.left > 0 ? authText.waitButton(wait.left) : authText.changeButton}
          </button>
        )}
      </form>
    </div>
  )
}
