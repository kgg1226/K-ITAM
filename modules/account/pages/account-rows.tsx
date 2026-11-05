'use client'

import { useEffect, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AccountDto } from '../dto'
import { ko } from '../locales/ko'

type PlanOpt = { id: string; softwareId: string; name: string }

/**
 * 계정 표. **관리자 여부와 좌석 소비는 따로 켠다** — 별개 축이다(03-flows 10).
 * 관리자라서 좌석을 안 쓰는 경우도, 관리자이면서 쓰는 경우도 있다.
 */
export function AccountRows({
  rows, plans, canWrite, showPerson,
}: {
  rows: AccountDto[]
  plans: PlanOpt[]
  canWrite: boolean
  showPerson: boolean
}) {
  const router = useRouter()
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  /**
   * 누른 자리를 **바로** 바꿔 보여준다. 서버 왕복을 기다리면 체크가 잠깐 되돌아가
   * 눌리지 않은 것처럼 보인다. 실패하면 원래대로 돌린다.
   */
  const [patched, setPatched] = useState<Record<string, Partial<AccountDto>>>({})
  const rowsKey = rows.map((r) => `${r.id}:${r.version}`).join(',')
  useEffect(() => {
    // 서버 값이 새로 오면 덧칠을 지운다. 그러지 않으면 다른 곳에서 바뀐 값을 가린다.
    setPatched({})
  }, [rowsKey])

  async function patch(a: AccountDto, body: Record<string, unknown>) {
    setBusy(a.id)
    setError('')
    setPatched((prev) => ({ ...prev, [a.id]: { ...prev[a.id], ...body } }))

    const res = await fetch(`/api/account/accounts/${a.id}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: a.version, ...body }),
    })
    setBusy('')
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setPatched((prev) => {
        const next = { ...prev }
        delete next[a.id]
        return next
      })
      return
    }
    router.refresh()
  }

  async function release(a: AccountDto) {
    setBusy(a.id)
    setError('')
    const res = await fetch(`/api/account/accounts/${a.id}`, { method: 'DELETE' })
    setBusy('')
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  return (
    <>
      {error && <p className="contract__error">{error}</p>}
      <div className="table-scroll">
        <table className="accounts">
          <thead>
            <tr>
              {showPerson && <th>{ko.colPerson}</th>}
              <th>{ko.colSoftware}</th>
              <th>{ko.colPlan}</th>
              <th>{ko.colLoginId}</th>
              <th>{ko.colAdmin}</th>
              <th>{ko.colSeat}</th>
              <th>{ko.colStatus}</th>
              {canWrite && <th />}
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const a = { ...row, ...patched[row.id] }
              const closed = a.status === 'CLOSED'
              const mine = plans.filter((p) => p.softwareId === a.softwareId)
              return (
                <tr key={a.id} className={closed ? 'is-archived' : undefined}>
                  {showPerson && (
                    <td>
                      {a.isShared ? (
                        <>
                          <span className="tag tag--quiet">{ko.shared}</span>
                          <span className="accounts__owner">{a.ownerName ?? '—'}</span>
                        </>
                      ) : (
                        (a.personName ?? '—')
                      )}
                    </td>
                  )}
                  <td>{a.softwareName}</td>
                  <td>
                    {canWrite && !closed ? (
                      <select
                        aria-label={ko.colPlan}
                        value={a.planId ?? ''}
                        disabled={busy === a.id}
                        onChange={(e) => patch(a, { planId: e.target.value || null })}
                      >
                        <option value="">{ko.noPlanOption}</option>
                        {mine.map((p) => (
                          <option key={p.id} value={p.id}>
                            {p.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      (a.planName ?? '—')
                    )}
                  </td>
                  <td>{a.loginId ?? '—'}</td>
                  <td>
                    {canWrite && !closed ? (
                      <input
                        type="checkbox" aria-label={ko.colAdmin}
                        checked={a.isAdmin} disabled={busy === a.id}
                        onChange={(e) => patch(a, { isAdmin: e.target.checked })}
                      />
                    ) : a.isAdmin ? (
                      ko.yes
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {canWrite && !closed ? (
                      <input
                        type="checkbox" aria-label={ko.colSeat}
                        checked={a.consumesSeat} disabled={busy === a.id}
                        onChange={(e) => patch(a, { consumesSeat: e.target.checked })}
                      />
                    ) : a.consumesSeat ? (
                      ko.yes
                    ) : (
                      '—'
                    )}
                  </td>
                  <td>
                    {canWrite && !closed ? (
                      <select
                        aria-label={ko.colStatus}
                        value={a.status} disabled={busy === a.id}
                        onChange={(e) => patch(a, { status: e.target.value })}
                      >
                        <option value="ACTIVE">{ko.accountStatus.ACTIVE}</option>
                        <option value="SUSPENDED">{ko.accountStatus.SUSPENDED}</option>
                      </select>
                    ) : (
                      <span className={`tag${closed ? ' tag--quiet' : ''}`}>
                        {ko.accountStatus[a.status]}
                      </span>
                    )}
                  </td>
                  {canWrite && (
                    <td className="num">
                      {!closed && (
                        <button
                          type="button" className="btn"
                          disabled={busy === a.id}
                          onClick={() => release(a)}
                        >
                          {ko.release}
                        </button>
                      )}
                    </td>
                  )}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      <p className="accounts__note">{ko.seatNote}</p>
    </>
  )
}
