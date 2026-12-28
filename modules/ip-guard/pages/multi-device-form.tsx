'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { localDeviceIds, registerThisDevice } from '@/core/ui/device-key'
import { authText } from '@/core/locales/ko'
import { ko } from '../locales/ko'

/**
 * 멀티 디바이스 줄(screens "IP 제한 설정" 접속 보안 탭, 03-flows 1 "켜고 끄기", 13-348 ② · 리뷰 R-292). 비밀번호 최소 길이 줄과 같은 꼴 —
 * 체크 한 줄 + "변경 사유" + "저장". 켜려는데 이 기기가 켜는 사람의 등록 기기가 아니면 저장을 막고, 최고 관리자에게 회색 링크 "이 기기 등록".
 * 저장을 누르면 확인 창(네이티브 dialog, 다른 설정의 확인 창과 같은 틀). 판단은 서버가 다시 한다.
 */
export function MultiDeviceForm({ on, usersWithoutDevice, activeDevices, myDeviceIds, canRegister }: {
  on: boolean
  usersWithoutDevice: number
  activeDevices: number
  myDeviceIds: string[]
  /** 이 기기 등록 — 최고 관리자만(코드를 발급할 수 있는 사람) */
  canRegister: boolean
}) {
  const router = useRouter()
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const [next, setNext] = useState(on)
  const [reason, setReason] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  // 이 브라우저의 키 가운데 서버가 이 사람의 해제되지 않은 기기로 아는 것 — 화면을 연 뒤 IndexedDB 에서 읽는다
  const [mine, setMine] = useState<string | null | undefined>(undefined)

  useEffect(() => {
    let live = true
    void localDeviceIds().then((ids) => { if (live) setMine(ids.find((x) => myDeviceIds.includes(x)) ?? null) })
    return () => { live = false }
  }, [myDeviceIds])

  const unchanged = next === on
  const needDevice = next && !on && !mine
  const blocked = busy || unchanged || reason.trim() === '' || needDevice

  async function registerHere() {
    setBusy(true); setError('')
    const r = await registerThisDevice(null)
    setBusy(false)
    if (r.ok) { setMine(r.keyId ?? null); router.refresh(); return }
    setError(r.cancelled ? authText.passkeyCancelled : ko.failed)
  }

  async function save(e: React.FormEvent) {
    e.preventDefault()
    setBusy(true); setError('')
    const res = await fetch('/api/settings/multi-device', {
      method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ on: next, reason, deviceKeyId: mine ?? null }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    ref.current?.close()
    setReason('')
    router.refresh()
  }

  return (
    <>
      <form className="ip-guard__add ip-guard__pwlen" noValidate onSubmit={(e) => { e.preventDefault(); if (!blocked) { setError(''); ref.current?.showModal() } }}>
        <label className="ip-guard__md-check" title={ko.mdHelp}>
          <input type="checkbox" checked={next} onChange={(e) => setNext(e.target.checked)} />
          <span>{ko.mdTitle}</span>
        </label>
        <label className="ip-guard__pwlen-reason">
          <span>{ko.pwReason}</span>
          <input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={200} required />
        </label>
        <button type="submit" className="btn btn--primary" disabled={blocked} aria-haspopup="dialog"
          title={needDevice ? ko.mdRegisterFirst : undefined}>{ko.pwSave}</button>
        {canRegister && mine === null && (
          <button type="button" className="ip-guard__md-register" onClick={registerHere} disabled={busy}>{ko.mdRegisterHere}</button>
        )}
        {error && !ref.current?.open && <p className="field-error" role="alert">{error}</p>}
      </form>
      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} className="log-review__dialog-title">{next ? ko.mdOnTitle : ko.mdOffTitle}</h2>
        <p className="features__counts">{next ? ko.mdOnCount(usersWithoutDevice) : ko.mdOffCount(activeDevices)}</p>
        <form onSubmit={save} className="log-review__form" noValidate>
          {error && <p role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{ko.mdCancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy}>{ko.pwSave}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
