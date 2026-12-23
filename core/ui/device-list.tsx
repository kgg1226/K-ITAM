'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { kstDayOf, kstStamp } from '@/core/domain/day'
import { deviceListText as t } from '@/core/locales/ko'
import { dropDeviceKeys, localDeviceIds } from '@/core/ui/device-key'

export type DeviceRow = { id: string; label: string; synced: boolean; createdAt: string; lastUsedAt: string | null }

/**
 * 등록 기기 표(screens "설정" 등록 기기 · 사용자별 권한 ⋯ "등록 기기", 13-348 ⑤ · 리뷰 R-292). 기기 이름 · 패스키(동기화만 회색 태그) ·
 * 마지막 사용 · [해제]. `mine` 이면 이 브라우저의 키와 맞는 줄에 청록 태그 "이 기기". 해제는 확인 창 뒤 — 해제한 기기는 표에서 빠진다.
 */
export function DeviceTable({ rows, mine = false }: { rows: DeviceRow[]; mine?: boolean }) {
  const router = useRouter()
  const id = useId()
  const ref = useRef<HTMLDialogElement>(null)
  const [here, setHere] = useState<string | null>(null)
  const [target, setTarget] = useState<DeviceRow | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!mine) return
    let live = true
    void localDeviceIds().then((ids) => { if (live) setHere(ids.find((x) => rows.some((r) => r.id === x)) ?? null) })
    return () => { live = false }
  }, [mine, rows])

  function ask(r: DeviceRow) {
    setTarget(r); setError('')
    ref.current?.showModal()
  }

  async function revoke(e: React.FormEvent) {
    e.preventDefault()
    if (!target) return
    setBusy(true); setError('')
    const res = await fetch('/api/access/devices', {
      method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: target.id }),
    })
    setBusy(false)
    if (!res.ok) { setError(t.failed); return }
    ref.current?.close()
    if (target.id === here) {
      // 이 기기 — 세션이 끝났다. 키도 지우고 로그인 화면으로(끝난 이유는 proxy 가 붙인다)
      await dropDeviceKeys([target.id])
      window.location.assign('/ko')
      return
    }
    router.refresh()
  }

  if (rows.length === 0) return <p className="devices__empty">{t.empty}</p>
  return (
    <>
      <table className="devices">
        <thead>
          <tr><th scope="col">{t.colName}</th><th scope="col">{t.colPasskey}</th><th scope="col">{t.colLast}</th><th scope="col"><span className="sr-only">{t.revoke}</span></th></tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id}>
              <td>{r.label}{r.id === here && <span className="devices__here">{t.here}</span>}</td>
              <td>{r.synced ? <span className="devices__synced" title={t.syncedHelp}>{t.synced}</span> : '—'}</td>
              <td title={r.lastUsedAt ? kstStamp(r.lastUsedAt) : undefined} className="tnum">
                {r.lastUsedAt ? kstDayOf(new Date(r.lastUsedAt))!.replaceAll('-', '/') : '—'}
              </td>
              <td><button type="button" className="btn btn--sm" aria-haspopup="dialog" onClick={() => ask(r)}>{t.revoke}</button></td>
            </tr>
          ))}
        </tbody>
      </table>
      <dialog ref={ref} className="log-review__dialog" aria-labelledby={`${id}-title`}>
        <h2 id={`${id}-title`} className="log-review__dialog-title">{target ? t.confirmTitle(target.label) : ''}</h2>
        <p className="features__counts">{target && target.id === here ? t.confirmHere : t.confirmOther}</p>
        <form onSubmit={revoke} className="log-review__form" noValidate>
          {error && <p role="alert" className="field-error">{error}</p>}
          <div className="log-review__actions">
            <button type="button" className="btn" onClick={() => ref.current?.close()}>{t.cancel}</button>
            <button type="submit" className="btn btn--primary" disabled={busy}>{t.revoke}</button>
          </div>
        </form>
      </dialog>
    </>
  )
}
