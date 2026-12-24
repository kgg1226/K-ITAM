'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { common } from '@/core/locales/ko'
import { ko } from '../locales/ko'

type Basis = { keyRoles: boolean; exporters: boolean }
type Count = { people: number; devices: number }

/**
 * 인터넷 접속 통제 구획(screens "IP 제한 설정" 접속 보안 탭, 03-flows 26 "인터넷 접속 통제 확인 줄", 13-322 · 리뷰 R-274).
 * 체크 칸 둘(fieldset + legend — Modern Web Guidance `forms`), 칸마다 자동값 "n명 · 단말 m대"(누르면 "표시: 인터넷 통제" 자산 목록),
 * 아래 변경 사유 · 저장 — 비밀번호 최소 길이 구획과 같은 꼴. 따로 켜고 끄는 스위치는 없다. 판단은 서버가 다시 한다.
 */
export function InternetControlForm({ basis, counts, href }: { basis: Basis; counts: Record<keyof Basis, Count>; href: string }) {
  const router = useRouter()
  const [next, setNext] = useState<Basis>(basis)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState(false)
  const unchanged = next.keyRoles === basis.keyRoles && next.exporters === basis.exporters

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError(''); setDone(false)
    const res = await fetch('/api/settings/internet-control', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...next, reason }),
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

  const keys: (keyof Basis)[] = ['keyRoles', 'exporters']
  return (
    <form className="ip-guard__add ip-guard__pwlen ip-guard__ic" onSubmit={save} noValidate>
      <fieldset className="ip-guard__ic-set">
        <legend className="sr-only">{common.internetControl.label}</legend>
        {keys.map((k) => (
          <span key={k} className="ip-guard__ic-row">
            <label className="ip-guard__md-check">
              <input type="checkbox" checked={next[k]} onChange={(e) => { setNext({ ...next, [k]: e.target.checked }); setDone(false) }} />
              <span>{common.internetControl[k]}</span>
            </label>
            <Link className="ip-guard__ic-count num" href={href}>{ko.icCount(counts[k].people, counts[k].devices)}</Link>
          </span>
        ))}
      </fieldset>
      <label className="ip-guard__pwlen-reason">
        <span>{ko.pwReason}</span>
        <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required />
      </label>
      <button type="submit" className="btn btn--primary" disabled={busy || unchanged || reason.trim() === ''}>{ko.pwSave}</button>
      {error && <p className="field-error" role="alert">{error}</p>}
      {done && <p className="form-help" role="status">{ko.pwSaved}</p>}
    </form>
  )
}
