'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { HwSupportDto } from '../dto'
import { ko } from '../locales/ko'
import { maxOsView } from '@/core/domain/os-name'
import { sendWithConfirm, useConfirm, withConfirm } from '@/core/ui/confirm-dialog'

/**
 * 교체·업그레이드 판정을 확인했다고 남긴다. **벤더 문서를 먼저 띄운다** —
 * 예산이 걸린 판정이라 문서로 한 번 보고 누르는 순서다(03-flows 7).
 */
export function ConfirmButton({
  assetId, policyLink,
}: { assetId: string; policyLink: string | null }) {
  const router = useRouter()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function confirm() {
    setBusy(true); setError('')
    const res = await fetch('/api/eol/confirm', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ assetId }),
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setBusy(false)
      return
    }
    // 서버 왕복이 끝난 뒤에 풀어 준다. 먼저 풀면 눌리지 않은 것처럼 보인다.
    await router.refresh()
    setBusy(false)
  }

  return (
    <span className="eol__actions">
      {policyLink && (
        <a className="eol__doc" href={policyLink} target="_blank" rel="noreferrer">
          {ko.policyDoc}
        </a>
      )}
      <button type="button" className="btn btn--sm" onClick={confirm} disabled={busy}>
        {ko.confirm}
      </button>
      {error && <span className="field-error">{error}</span>}
    </span>
  )
}

/**
 * 모델별 설치 가능한 최신 OS(`hw_support`, 13-447 · 리뷰 R-417). 공개 API 가 없어 사람이 적는다 —
 * **등록 경로를 빼면 데이터가 들어갈 길이 없다**(07-pitfalls 38).
 */
export function HwEditor({
  rows, canManage,
}: { rows: HwSupportDto[]; canManage: boolean }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [model, setModel] = useState('')
  const [maxOs, setMaxOs] = useState('')
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')
  const { ask, dialog } = useConfirm()

  async function send(url: string, method: string, body?: unknown) {
    setError('')
    const res = await fetch(url, {
      method,
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify(body) : undefined,
    })
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return false
    }
    await router.refresh()
    return true
  }

  async function add(e: React.FormEvent) {
    e.preventDefault()
    setBusy('add')
    if (await send('/api/eol/hw-support', 'POST', { model, maxOs })) {
      setModel(''); setMaxOs(''); setOpen(false)
    }
    setBusy('')
  }

  // 판정이 달라지는 자산이 있으면 서버가 409 와 영향 줄을 돌려주고 확인 창을 연다(confirm-0101, 리뷰 R-389)
  async function remove(r: HwSupportDto) {
    setBusy(r.id); setError('')
    const url = `/api/eol/hw-support/${r.id}`
    const res = await sendWithConfirm(
      (confirmed) => fetch(withConfirm(url, confirmed), { method: 'DELETE' }),
      (lines) => ask({ title: ko.hwDeleteTitle(r.model), lines, action: ko.remove, danger: true }),
    )
    if (res && !res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
    } else if (res) await router.refresh()
    setBusy('')
  }

  return (
    <>
      {dialog}
      {canManage && !open && (
        <button type="button" className="btn" onClick={() => setOpen(true)}>{ko.hwAdd}</button>
      )}

      {open && (
        <form className="inline-form" onSubmit={add}>
          <div>
            <label htmlFor="hw-model">{ko.hwModel}</label>
            <input id="hw-model" value={model} onChange={(e) => setModel(e.target.value)}
                   required maxLength={120} />
          </div>
          <div>
            <label htmlFor="hw-maxos">{ko.hwMaxOs}</label>
            <input id="hw-maxos" value={maxOs} onChange={(e) => setMaxOs(e.target.value)}
                   required maxLength={60} placeholder="windows 11-24h2" />
            <span className="field-hint">{ko.hwMaxOsHint}</span>
          </div>
          <button type="submit" className="btn btn--primary" disabled={busy === 'add'}>
            {ko.hwSave}
          </button>
          <button type="button" className="btn" onClick={() => { setOpen(false); setError('') }}>
            {ko.cancel}
          </button>
        </form>
      )}

      {error && <p className="field-error">{error}</p>}

      {rows.length === 0 ? (
        <p className="eol__empty">{ko.hwEmpty}</p>
      ) : (
        <div className="table-scroll">
          <table className="hw">
            <thead>
              <tr>
                <th>{ko.hwModel}</th>
                <th>{ko.hwMaxOs}</th>
                {canManage && <th className="hw__act-col"><span className="sr-only">{ko.hwRemove}</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id}>
                  <td>{r.model}</td>
                  <td className="hw__maxos">{maxOsView(r.maxOs)}</td>
                  {canManage && (
                    <td className="hw__act-col">
                      <button type="button" className="btn btn--sm" disabled={busy === r.id}
                              onClick={() => remove(r)}>
                        {ko.hwRemove}
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
