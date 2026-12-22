'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { PASSWORD_MIN_CEIL, PASSWORD_MIN_FLOOR, isPasswordMinAllowed } from '@/core/domain/access/password'
import { common } from '@/core/locales/ko'
import { ko } from '../locales/ko'

/**
 * 비밀번호 최소 길이 칸(03-decisions 13-338, 리뷰 R-285). 꼴은 같은 탭의 허용 IP 추가 칸과 같다 — 좁은 숫자 칸 뒤에 단위 "자",
 * 변경 사유 칸, 저장 버튼. 범위를 벗어나면 칸 아래에 붉은 글자 한 줄(기존 입력 오류와 같은 꼴). 판단은 서버가 다시 한다.
 */
export function PasswordLengthForm({ value }: { value: number }) {
  const router = useRouter()
  const [length, setLength] = useState(String(value))
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)

  const n = Number(length)
  const outOfRange = length.trim() !== '' && !isPasswordMinAllowed(n)
  const unchanged = n === value

  async function save(e: React.FormEvent) {
    e.preventDefault()
    if (!isPasswordMinAllowed(n)) { setError(common.passwordLength.range(PASSWORD_MIN_FLOOR, PASSWORD_MIN_CEIL)); return }
    setBusy(true); setError(''); setDone(false)
    const res = await fetch('/api/settings/password-length', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ length: n, reason }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    setReason(''); setDone(true)
    await router.refresh()
    setBusy(false)
  }

  return (
    <form className="ip-guard__add ip-guard__pwlen" onSubmit={save} noValidate>
      {/* 제목(h2)이 칸 이름이라 위 글자는 두지 않는다 — 칸 이름은 aria-label 로 */}
      <span className="ip-guard__pwlen-field">
        <input type="number" aria-label={ko.pwTitle} inputMode="numeric" min={PASSWORD_MIN_FLOOR} max={PASSWORD_MIN_CEIL} step={1} value={length}
          aria-invalid={outOfRange || undefined} aria-describedby={outOfRange ? 'pwlen-range' : undefined}
          onChange={(e) => { setLength(e.target.value); setDone(false) }} required />
        <span aria-hidden="true">{ko.pwUnit}</span>
      </span>
      <label className="ip-guard__pwlen-reason">
        <span>{ko.pwReason}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required />
      </label>
      <button type="submit" className="btn btn--primary" disabled={busy || unchanged || outOfRange || reason.trim() === ''}>{ko.pwSave}</button>
      {outOfRange && <p id="pwlen-range" className="field-error">{common.passwordLength.range(PASSWORD_MIN_FLOOR, PASSWORD_MIN_CEIL)}</p>}
      {error && !outOfRange && <p className="field-error" role="alert">{error}</p>}
      {done && <p className="form-help" role="status">{ko.pwSaved}</p>}
    </form>
  )
}
