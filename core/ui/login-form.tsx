'use client'

import { useEffect, useRef, useState } from 'react'
import { signIn } from '@/lib/auth-client'
import { authText, loginText } from '@/core/locales/ko'
import { retryAfterOf, useRetryWait } from '@/core/ui/use-retry-wait'
import { signInErrorKind } from '@/core/domain/access/sign-in-error'
import { DEVICE_CHECK_REQUIRED, DEVICE_NOT_REGISTERED } from '@/core/domain/access/multi-device'
import { deviceSignIn, localDeviceIds } from '@/core/ui/device-key'
import { safeNextPath } from '@/core/domain/auth/next-path'

/**
 * 로그인 화면을 다시 여는 경로(회사 계정 → 기기 확인 `?step=device`)에서 로그인한 뒤 열 화면을 잃지 않게 두는 곳(13-403 · 리뷰 R-356).
 * 탭을 닫으면 사라지는 sessionStorage 이고, 사용하면 바로 지운다. 꺼낼 때도 허용 판정을 다시 한다
 */
const NEXT_KEY = 'k-itam.login-next'

function storeNext(v: string | null) {
  try {
    if (v) sessionStorage.setItem(NEXT_KEY, v)
    else sessionStorage.removeItem(NEXT_KEY)
  } catch { /* 저장소를 쓸 수 없는 브라우저 — 대시보드로 연다 */ }
}

/** 로그인한 뒤 열 주소 — 주소의 `next`, 없으면 저장해 둔 값, 둘 다 없거나 허용하지 않으면 대시보드. 꺼낸 값은 지운다 */
function takeNext(next: string | null): string {
  let kept: string | null = null
  try { kept = sessionStorage.getItem(NEXT_KEY) } catch { /* 위와 같다 */ }
  storeNext(null)
  return next ?? safeNextPath(kept) ?? '/ko'
}

/** 빈 칸 알림이 붙는 칸(screens "로그인" 입력 편의 · 다듬기 "빈 칸") */
type Field = 'email' | 'password'

/**
 * 로그인 입력(screens.md "로그인", 03-decisions 13-143 · 13-191, 리뷰 R-58 · R-108). 제목 아래 회사명은 서버 화면이 읽어 넘긴다
 * (05-questions U6-3) — 로그인 전이라 회사명 말고는 아무것도 받지 않는다.
 *
 * 입력 편의(13-191) — 비밀번호 보기 · Caps Lock 알림 · 빈 칸이면 보내지 않고 그 칸 아래 알림 · 실패하면 비밀번호 칸을 비우고 그 칸으로 초점.
 * 문구 · 동작 규칙(없는 계정 = 틀린 비밀번호 같은 문구 · 속도 제한 남은 초 · 403 코드 표)과 자동완성 속성은 그대로다.
 * 보기 단추는 `type` 만 바꾼다 — 값은 이 칸의 상태에만 있고 주소 · 로그 · 저장소 어디에도 남기지 않는다.
 */
/** 회사 계정 로그인(03-flows 32, 13-282) — 켜진 설치처만. 공급자 id 는 lib/auth.ts 와 같은 값 */
export type CompanySignIn = { providerId: string } | null

export function LoginForm({ companyName, company = null, initialError = '', initialBand = null, deviceStep = false, next = null }: {
  companyName: string
  company?: CompanySignIn
  /** 회사 계정에서 돌아올 때 주소의 `?error=` 로 고른 문장(서버 화면이 고른다) */
  initialError?: string
  /** 앱이 끝낸 세션으로 왔을 때의 무채색 band(13-348) — 문장과 종료 시각(title) */
  initialBand?: { text: string; title?: string } | null
  /** 회사 계정에서 돌아와 기기 확인을 이어 한다(`?step=device`, 멀티 디바이스) */
  deviceStep?: boolean
  /** 로그인한 뒤 열 화면 — 서버 화면이 `?next=` 를 허용 판정한 값(13-403). 없으면 대시보드 */
  next?: string | null
}) {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState(initialError)
  const [band, setBand] = useState(initialBand)
  const [busy, setBusy] = useState(false)
  const [shown, setShown] = useState(false)
  const [caps, setCaps] = useState(false)
  // 관리자 로그인 펼침 — 비밀번호 로그인이 실패해 다시 그려도 펼친 채로 둔다
  const [adminOpen, setAdminOpen] = useState(false)
  const [blank, setBlank] = useState<Partial<Record<Field, true>>>({})
  const emailRef = useRef<HTMLInputElement>(null)
  const passwordRef = useRef<HTMLInputElement>(null)
  const wait = useRetryWait()

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    // 빈 칸이 있으면 서버로 보내지 않는다 — 그 칸 아래 알림, 첫 빈 칸으로 초점(13-191)
    const empty: Partial<Record<Field, true>> = {}
    if (email.trim() === '') empty.email = true
    if (password === '') empty.password = true
    setBlank(empty)
    if (empty.email || empty.password) {
      setError('')
      ;(empty.email ? emailRef : passwordRef).current?.focus()
      return
    }
    // 보낼 때는 다시 가린다 — 보이는 채(type=text)로 두면 브라우저가 입력 기록으로 남길 수 있다(security-audit 안내 모드)
    setShown(false)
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
      // 멀티 디바이스(13-348 ②) — 비밀번호는 맞았다. 기기 확인으로 이어 간다(오류가 아니다)
      if (res.error.code === DEVICE_CHECK_REQUIRED) { setError(''); setBand(null); await deviceCheck(); return }
      // 403 은 상태가 아니라 본문의 코드로 가른다(R-21). IP 이유만 "허용되지 않은 네트워크" —
      // 비밀번호를 아는 사람에게만 보이는 문구다. 오리진 불일치는 설정 문제, 가를 수 없으면 일반 문구.
      setError(authText[signInErrorKind(res.error.status, res.error.code)])
      // 실패한 뒤 — 비밀번호 칸을 비우고 그 칸으로 초점, 이메일은 남긴다(13-191)
      setPassword('')
      passwordRef.current?.focus()
      return
    }
    // 세션 쿠키가 막 생겼으므로 라우터 캐시를 믿지 않고 통째로 다시 불러온다. 요청했던 화면이 있으면 그 화면(13-403)
    window.location.assign(takeNext(next))
  }

  /**
   * 멀티 디바이스의 기기 확인(03-flows 1 "동시 로그인 · 멀티 디바이스" 순서 2 · 3). 이 브라우저에 그 계정의 기기 등록 키가 없으면 곧장
   * 기기 등록 화면으로. 있으면 패스키 창을 띄우고 같은 일회용 값을 기기 등록 키로도 서명해 보낸다. 칸 · 버튼은 늘지 않는다
   */
  async function deviceCheck() {
    setBusy(true)
    const st = await fetch('/api/access/device-step', { credentials: 'same-origin' })
    if (!st.ok) { setBusy(false); setError(authText.cannotSignIn); return }
    const { deviceIds } = (await st.json()) as { deviceIds: string[] }
    const mine = (await localDeviceIds()).find((id) => deviceIds.includes(id))
    // 기기 등록 뒤에는 대시보드를 연다(07-permissions-session 표) — 저장해 둔 화면을 지운다
    if (!mine) { storeNext(null); window.location.assign('/ko/device-register'); return }
    const r = await deviceSignIn(mine)
    if (r.ok) { window.location.assign(takeNext(next)); return }
    setBusy(false)
    setPassword('')
    if (r.cancelled) { setError(authText.passkeyCancelled); return }
    if (r.code === DEVICE_NOT_REGISTERED) { setBand({ text: authText.deviceNotRegistered }); return }
    setError(authText[signInErrorKind(r.status, r.code)])
  }

  // 로그인한 뒤 열 화면을 저장해 둔다 — 회사 계정에서 기기 확인(`?step=device`)으로 돌아오면 주소에 `next` 가 없다. 그 밖에 `next` 없이
  // 연 로그인 화면(로그아웃 뒤 등)은 지난 값을 지운다(07-permissions-session "로그인한 뒤 표시할 화면")
  useEffect(() => {
    if (next) storeNext(next)
    else if (!deviceStep) storeNext(null)
  }, [next, deviceStep])

  // 회사 계정에서 돌아와 기기 확인을 이어 한다 — 화면을 연 뒤 한 번
  const stepRan = useRef(false)
  useEffect(() => {
    if (!deviceStep || stepRan.current) return
    stepRan.current = true
    void deviceCheck()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 처음 한 번만
  }, [deviceStep])

  /** 보기 · 숨기기 — `type` 만 바꾸고 커서는 칸에 남긴다(13-191) */
  function toggleShown() {
    const el = passwordRef.current
    const at = el ? [el.selectionStart, el.selectionEnd] as const : null
    setShown((v) => !v)
    if (!el) return
    el.focus()
    // type 이 바뀌면 선택 범위가 처음으로 돌아가는 브라우저가 있어 다음 그리기 뒤에 되돌린다
    requestAnimationFrame(() => { if (at && at[0] !== null && at[1] !== null) el.setSelectionRange(at[0], at[1]) })
  }

  /** Caps Lock — 키를 누르고 뗄 때마다 다시 본다(`getModifierState`). 칸을 떠나면 지운다 */
  function readCaps(e: React.KeyboardEvent<HTMLInputElement>) {
    setCaps(e.getModifierState('CapsLock'))
  }

  /** 회사 계정으로 — 공급자로 보낸다. 돌아올 곳은 요청했던 화면(없으면 첫 화면), 거절 · 오류면 이 화면(`?error=`, `next` 유지) */
  async function companySignIn() {
    if (!company) return
    setBusy(true)
    setError('')
    const res = await signIn.social({
      provider: company.providerId as 'google', callbackURL: next ?? '/ko',
      errorCallbackURL: next ? `/ko/login?next=${encodeURIComponent(next)}` : '/ko/login',
    })
    if (res.error) {
      setBusy(false)
      setError(authText.companyDenied)
    }
  }

  const waiting = wait.left > 0
  const notice = waiting ? authText.tooMany(wait.left) : error

  const passwordForm = (
    <>
      {/* 빈 칸 알림은 이 화면의 문구로 한다 — 브라우저 말풍선 대신(noValidate). required 는 의미로 남긴다 */}
      <form onSubmit={submit} noValidate>
        <div className="login__field">
          <label htmlFor="email">{loginText.email}</label>
          <input id="email" ref={emailRef} type="email" value={email} autoComplete="username" spellCheck={false} required
            aria-invalid={blank.email ? true : false} aria-describedby={blank.email ? 'email-blank' : undefined}
            onChange={(e) => { setEmail(e.target.value); if (blank.email) setBlank((b) => ({ ...b, email: undefined })) }} />
          {blank.email && <p id="email-blank" className="login__blank">{loginText.emailBlank}</p>}
        </div>

        <div className="login__field">
          <label htmlFor="password">{loginText.password}</label>
          <div className="login__pw">
            <input id="password" ref={passwordRef} type={shown ? 'text' : 'password'} value={password} autoComplete="current-password"
              spellCheck={false} required
              aria-invalid={blank.password ? true : false}
              aria-describedby={[blank.password ? 'password-blank' : '', caps ? 'password-caps' : ''].filter(Boolean).join(' ') || undefined}
              onKeyDown={readCaps} onKeyUp={readCaps} onBlur={() => setCaps(false)}
              onChange={(e) => { setPassword(e.target.value); if (blank.password) setBlank((b) => ({ ...b, password: undefined })) }} />
            <button type="button" className="login__show" aria-pressed={shown} aria-label={loginText.showLabel}
              aria-controls="password" onClick={toggleShown}>
              {shown ? loginText.hide : loginText.show}
            </button>
          </div>
          {blank.password && <p id="password-blank" className="login__blank">{loginText.passwordBlank}</p>}
          {/* 켜졌다는 사실만 조용히 — 소리 내어 끊지 않는다(aria-live polite) */}
          <p id="password-caps" className="login__caps" aria-live="polite">{caps ? loginText.capsLock : ''}</p>
        </div>

        <button type="submit" className={company ? 'btn' : 'btn btn--primary'} disabled={busy || waiting}>
          {busy ? loginText.checking : waiting ? authText.waitButton(wait.left) : loginText.submit}
        </button>
      </form>
      <p className="login__forgot">{loginText.forgot}</p>
    </>
  )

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
        {/* 오류 · 대기 문구는 머리 바로 아래 한 곳(13-191) */}
        {notice && <p role="alert" className={waiting ? 'login__notice login__notice--wait' : 'login__notice'}>{notice}</p>}
        {/* 끝난 세션 · 등록 안 된 기기 — 오류가 아니라 안내라 무채색 band(13-348, screens "로그인" 동시 로그인 · 멀티 디바이스) */}
        {!notice && band && <p role="status" className="login__band" title={band.title}>{band.text}</p>}
        {company ? (
          <>
            {/* 회사 계정이 켜진 설치처(13-282 ①) — 주 버튼 하나. 아이디 · 비밀번호는 "관리자 로그인" 을 눌러야 펼쳐진다(비상용 최고 관리자) */}
            <button type="button" className="btn btn--primary login__company-btn" disabled={busy || waiting} onClick={companySignIn}>
              {loginText.company}
            </button>
            <details className="login__admin" open={adminOpen} onToggle={(e) => setAdminOpen(e.currentTarget.open)}>
              <summary>{loginText.adminSignIn}</summary>
              {passwordForm}
            </details>
          </>
        ) : passwordForm}
      </div>
      <p className="login__foot">{loginText.foot}</p>
    </main>
  )
}
