'use client'

import { useId, useRef, useState } from 'react'
import { MoreMenu } from '@/core/ui/more-menu'
import { DeviceTable, type DeviceRow } from '@/core/ui/device-list'
import { codeForDisplay } from '@/core/domain/access/multi-device'
import { deviceListText as t } from '@/core/locales/ko'

/**
 * 사용자별 권한 편집 머리의 ⋯ 두 메뉴(screens "사용자별 권한", 13-348 ④ ⑤ · 리뷰 R-292) — 멀티 디바이스가 켜져 있을 때만 그린다.
 * "기기 등록 코드 발급" 은 열 때마다 새 코드를 만들고(앞 코드는 만료) 원문을 이 창에만 한 번 보인다. "등록 기기" 는 그 사람의 기기 표.
 */
export function UserDeviceMenu({ userId }: { userId: string }) {
  const id = useId()
  const codeRef = useRef<HTMLDialogElement>(null)
  const listRef = useRef<HTMLDialogElement>(null)
  const [code, setCode] = useState<string | null>(null)
  const [error, setError] = useState('')
  const [copied, setCopied] = useState(false)
  const [rows, setRows] = useState<DeviceRow[] | null>(null)

  async function issue() {
    setCode(null); setError(''); setCopied(false)
    codeRef.current?.showModal()
    const res = await fetch('/api/admin/device-codes', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ userId }),
    })
    const j = (await res.json().catch(() => null)) as { code?: string; message?: string } | null
    if (!res.ok || !j?.code) { setError(j?.message ?? t.issueFailed); return }
    setCode(j.code)
  }

  async function copy() {
    if (!code) return
    await navigator.clipboard.writeText(code).then(() => setCopied(true), () => setCopied(false))
  }

  async function list() {
    setRows(null)
    listRef.current?.showModal()
    const res = await fetch(`/api/access/devices?user=${encodeURIComponent(userId)}`)
    setRows(res.ok ? ((await res.json()) as DeviceRow[]) : [])
  }

  /** 창을 닫으면 코드를 화면에서도 지운다 — 다시 보려면 새로 발급한다 */
  function closeCode() {
    codeRef.current?.close()
    setCode(null)
  }

  return (
    <>
      <MoreMenu items={[{ label: t.issueMenu, onSelect: () => void issue() }, { label: t.listMenu, onSelect: () => void list() }]} />
      <dialog ref={codeRef} className="log-review__dialog" aria-labelledby={`${id}-code`} onClose={() => setCode(null)}>
        <h2 id={`${id}-code`} className="log-review__dialog-title">{t.issueTitle}</h2>
        {error && <p role="alert" className="field-error">{error}</p>}
        {code && (
          <>
            <div className="devcode__row">
              <p className="devcode" aria-live="polite">{codeForDisplay(code)}</p>
              <button type="button" className="btn" onClick={copy}>{copied ? t.copied : t.copy}</button>
            </div>
            <p className="devcode__note">{t.issueNote}</p>
          </>
        )}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={closeCode}>{t.close}</button>
        </div>
      </dialog>
      <dialog ref={listRef} className="log-review__dialog" aria-labelledby={`${id}-list`}>
        <h2 id={`${id}-list`} className="log-review__dialog-title">{t.listMenu}</h2>
        {rows && <DeviceTable rows={rows} />}
        <div className="log-review__actions">
          <button type="button" className="btn" onClick={() => listRef.current?.close()}>{t.close}</button>
        </div>
      </dialog>
    </>
  )
}
