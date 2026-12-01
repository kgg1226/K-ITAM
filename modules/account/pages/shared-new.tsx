'use client'

import { useState } from 'react'
import { personOptionLabel } from '@/core/domain/person-sub'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'

type Opt = { id: string; name: string; orgName?: string | null; title?: string | null }

/**
 * 공용계정 등록. 사람에게 묶이지 않는 계정이라 **책임자와 접근 가능자 명단이
 * 반드시 있어야 한다** — 03-flows 11. 둘 다 없으면 저장을 보내지 않는다.
 * 책임자는 지정할 수 있는 사람(`responsibles`)에서 고르고, 다른 사람을 고르면 만든 사람이 이관 확인까지 맡는다(03-flows 21, R-30).
 */
export function SharedNew({ software, people, responsibles }: { software: Opt[]; people: Opt[]; responsibles: Opt[] }) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [softwareId, setSoftwareId] = useState('')
  const [sharedAccountResponsibleId, setSharedAccountResponsibleId] = useState('')
  const [loginId, setLoginId] = useState('')
  const [access, setAccess] = useState<string[]>([])

  function toggle(id: string) {
    setAccess((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (!softwareId) return setError(ko.pickSoftware)
    if (!sharedAccountResponsibleId) return setError(ko.responsibleRequired)
    if (access.length === 0) return setError(ko.accessRequired)

    setBusy(true)
    setError('')
    const res = await fetch('/api/account/accounts', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        softwareId,
        planId: null,
        personId: null,
        isAdmin: true,
        consumesSeat: false,
        isShared: true,
        sharedAccountResponsibleId,
        loginId: loginId.trim() || null,
        access,
      }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    setOpen(false)
    setSoftwareId('')
    setSharedAccountResponsibleId('')
    setLoginId('')
    setAccess([])
    router.refresh()
  }

  if (!open) {
    return (
      <button type="button" className="btn btn--primary" onClick={() => setOpen(true)}>
        {ko.addShared}
      </button>
    )
  }

  return (
    <form className="assign" onSubmit={submit}>
      <div className="inline-form">
        <div>
          <label htmlFor="shared-sw">{ko.colSoftware}</label>
          <select id="shared-sw" value={softwareId} onChange={(e) => setSoftwareId(e.target.value)}>
            <option value="">—</option>
            {software.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="shared-responsible">{ko.colResponsible}</label>
          <select
            id="shared-responsible" value={sharedAccountResponsibleId} aria-describedby="shared-responsible-help"
            onChange={(e) => setSharedAccountResponsibleId(e.target.value)}
          >
            <option value="">—</option>
            {responsibles.map((p) => (
              <option key={p.id} value={p.id}>
                {personOptionLabel(p)}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="shared-login">{ko.colLoginId}</label>
          <input
            id="shared-login" maxLength={120} value={loginId}
            onChange={(e) => setLoginId(e.target.value)}
          />
        </div>
      </div>
      {/* 만들기 칸 아래 한 줄 — 칸 안에 두면 칸 높이가 달라져 이름표가 어긋난다 */}
      <p id="shared-responsible-help" className="form-help">{ko.sharedMakerHolds}</p>

      <fieldset>
        <legend>{ko.accessList}</legend>
        <p className="form-help">{ko.accessNeeded}</p>
        <div className="shared-card__people">
          {people.map((p) => (
            <label key={p.id} className="inline-check">
              <input type="checkbox" checked={access.includes(p.id)} onChange={() => toggle(p.id)} />
              {p.name}
            </label>
          ))}
        </div>
      </fieldset>

      {error && <p className="field-error">{error}</p>}
      <div className="contract__actions-row">
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {ko.save}
        </button>
        <button type="button" className="btn" onClick={() => setOpen(false)}>
          {ko.cancel}
        </button>
      </div>
    </form>
  )
}
