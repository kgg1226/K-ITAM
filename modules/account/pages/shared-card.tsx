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
  const [sharedAccountResponsibleId, setSharedAccountResponsibleId] = useState(account.sharedAccountResponsibleId ?? '')
  const [access, setAccess] = useState<string[]>([])

  /**
   * **가장 최근 한 묶음만** 고른다. 기록은 시점별로 쌓이므로 전부 합치면
   * 한 번이라도 명단에 올랐던 사람이 영영 남아, 접근을 뗀 사람이 접근자로 보인다.
   * ISMS-P 2.5.2 는 시점 스냅샷으로 소명하는 구조다 — 합집합은 소명을 뒤집는다.
   *
   * `listAccessRecords` 가 `recordedAt desc` 로 주므로 첫 행과 같은 시각만 남긴다.
   */
  const at = records[0]?.recordedAt ?? null
  const latest = at === null ? [] : records.filter((r) => r.recordedAt === at)

  function toggle(id: string) {
    setAccess((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  async function save() {
    if (!sharedAccountResponsibleId) {
      setError(ko.responsibleRequired)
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
      body: JSON.stringify({ version: account.version, sharedAccountResponsibleId, access }),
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
          <dt>{ko.colResponsible}</dt>
          <dd>{account.sharedAccountResponsibleName ?? '—'}</dd>
        </div>
        <div>
          <dt>
            {ko.accessList}
            {/* 어느 시점 명단인지 적지 않으면 무엇을 소명하는 기록인지 알 수 없다. */}
            {at && <span className="shared-card__at">{at.slice(0, 10)}</span>}
          </dt>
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
        {records.length > latest.length && (
          <div>
            <dt>{ko.accessHistory}</dt>
            <dd>
              <details className="shared-card__history">
                <summary>{ko.accessHistoryCount(records.length - latest.length)}</summary>
                <ul>
                  {records.slice(latest.length).map((r) => (
                    <li key={r.id}>
                      <span className="shared-card__at">{r.recordedAt.slice(0, 10)}</span>
                      {r.personName}
                    </li>
                  ))}
                </ul>
              </details>
            </dd>
          </div>
        )}
      </dl>

      <button type="button" className="btn" onClick={() => setOpen(!open)}>
        {open ? ko.cancel : ko.changeOwner}
      </button>

      {open && (
        <div className="shared-card__form">
          <div>
            <label htmlFor={`responsible-${account.id}`}>{ko.colResponsible}</label>
            <select
              id={`responsible-${account.id}`}
              value={sharedAccountResponsibleId}
              onChange={(e) => setSharedAccountResponsibleId(e.target.value)}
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
            <p className="form-help">{ko.accessNeeded}</p>
            <div className="shared-card__people">
              {people.map((p) => (
                <label key={p.id} className="inline-check">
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

          {error && <p className="field-error">{error}</p>}
          <button type="button" className="btn btn--primary" disabled={busy} onClick={save}>
            {ko.save}
          </button>
        </div>
      )}
    </article>
  )
}
