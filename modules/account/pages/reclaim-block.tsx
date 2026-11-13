'use client'

import { useState } from 'react'
import Link from 'next/link'
import { useRouter, useParams } from 'next/navigation'
import type { ReclaimRowDto } from '../dto'
import { ko } from '../locales/ko'

/**
 * 회수 대기. 퇴사자가 들고 있는 계정이다. **이유에 따라 할 일이 다르다** — 03-flows 10.
 * `HOLDER_LEFT` 는 계정을 해제하는 일, `RESPONSIBLE_LEFT` 는 책임자를 새로 지정하는 일이다.
 */
export function ReclaimBlock({ rows, canWrite }: { rows: ReclaimRowDto[]; canWrite: boolean }) {
  const router = useRouter()
  const locale = (useParams().locale as string) ?? 'ko'
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  async function release(r: ReclaimRowDto) {
    setBusy(r.accountId)
    setError('')
    const res = await fetch(`/api/account/accounts/${r.accountId}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: r.version }),
    })
    setBusy('')
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  const holders = rows.filter((r) => r.reason === 'HOLDER_LEFT')
  const responsibles = rows.filter((r) => r.reason === 'RESPONSIBLE_LEFT')

  return (
    <aside className="reclaim">
      <h2>
        {ko.reclaimTitle}
        <span className="contracts__renew-count">{rows.length}</span>
      </h2>

      {holders.length > 0 && (
        <>
          <p className="reclaim__why">{ko.holderLeft}</p>
          <ul>
            {holders.map((r) => (
              <li key={r.accountId}>
                <span className="reclaim__person">{r.personName}</span>
                <span>{r.softwareName}</span>
                {r.planName && <span className="tag tag--quiet">{r.planName}</span>}
                {r.loginId && <span className="reclaim__login">{r.loginId}</span>}
                {canWrite && (
                  <button
                    type="button" className="btn"
                    disabled={busy === r.accountId}
                    onClick={() => release(r)}
                  >
                    {ko.release}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </>
      )}

      {responsibles.length > 0 && (
        <>
          <p className="reclaim__why">{ko.responsibleLeft}</p>
          <ul>
            {responsibles.map((r) => (
              <li key={r.accountId}>
                <span className="reclaim__person">{r.personName}</span>
                <span>{r.softwareName}</span>
                {r.loginId && <span className="reclaim__login">{r.loginId}</span>}
                {/* 할 일만 적고 갈 곳이 없으면 찾아다니게 된다. 조치 화면으로 보낸다. */}
                <Link className="btn" href={`/${locale}/accounts/shared`}>
                  {ko.needNewOwner}
                </Link>
              </li>
            ))}
          </ul>
        </>
      )}

      {error && <p className="field-error">{error}</p>}
    </aside>
  )
}
