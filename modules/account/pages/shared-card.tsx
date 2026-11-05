'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AccessRecordDto, AccountDto } from '../dto'
import { ko } from '../locales/ko'

type PersonOpt = { id: string; name: string }

/**
 * 공용계정 한 장. 책임자를 바꾸려면 **접근 가능자 명단을 함께 적어야 한다** —
 * 명단 없이 저장되는 길을 두지 않는다(03-flows 11). 기록은 시점별로 쌓이고
 * 현재 명단을 덮어쓰지 않으므로 같은 사람이 여러 번 나온다.
 */
export function SharedCard({
  account, people, records,
}: {
  account: AccountDto
  people: PersonOpt[]
  records: AccessRecordDto[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [ownerId, setOwnerId] = useState(account.ownerId ?? '')
  const [access, setAccess] = useState<string[]>([])

  // 가장 최근에 기록된 명단을 접어 보여준다. 같은 사람이 여러 번 나오므로 한 번만 센다.
  const latest = [...new Map(records.map((r) => [r.personId, r])).values()]

  function toggle(id: string) {
    setAccess((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function save() {
    if (!ownerId) {
      setError(ko.ownerRequired)
      return
    }
    if (access.length === 0) {
      setError(ko.accessRequired)
      return
    }
    setBusy(true)
    setError('')
    const res = await fetch(`/api/account/accounts/${account.id}/shared`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: account.version, ownerId, access }),
    })
    setBusy(false)
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    setOpen(false)
    setAccess([])
    router.refresh()
  }

  return (
    <article className="shared-card">
      <div className="shared-card__head">
        <span className="shared-card__name">{account.softwareName}</span>
        <span className="shared__id">{account.loginId ?? '—'}</span>
        <span className={`tag${account.status === 'ACTIVE' ? '' : ' tag--warn'}`}>
          {ko.accountStatus[account.status]}
        </span>
      </div>

      <dl className="shared-card__facts">
        <div>
          <dt>{ko.colOwner}</dt>
          <dd>{account.ownerName ?? '—'}</dd>
        </div>
        <div>
          <dt>{ko.accessList}</dt>
          <dd>
            {latest.length === 0 ? (
              <span className="shared-card__none">{ko.noAccessYet}</span>
            ) : (
              latest.map((r) => (
                <span key={r.id} className="tag tag--quiet">
                  {r.personName}
                </span>
              ))
            )}
          </dd>
        </div>
      </dl>

      <button type="button" className="btn" onClick={() => setOpen(!open)}>
        {open ? ko.cancel : ko.changeOwner}
      </button>

      {open && (
        <div className="shared-card__form">
          <div>
            <label htmlFor={`owner-${account.id}`}>{ko.colOwner}</label>
            <select
              id={`owner-${account.id}`}
              value={ownerId}
              onChange={(e) => setOwnerId(e.target.value)}
            >
              <option value="">—</option>
              {people.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>

          <fieldset>
            <legend>{ko.accessList}</legend>
            <p className="contract-form__help">{ko.accessNeeded}</p>
            <div className="shared-card__people">
              {people.map((p) => (
                <label key={p.id} className="contract-form__check">
                  <input
                    type="checkbox"
                    checked={access.includes(p.id)}
                    onChange={() => toggle(p.id)}
                  />
                  {p.name}
                </label>
              ))}
            </div>
          </fieldset>

          {error && <p className="contract__error">{error}</p>}
          <button type="button" className="btn btn--primary" disabled={busy} onClick={save}>
            {ko.save}
          </button>
        </div>
      )}
    </article>
  )
}
