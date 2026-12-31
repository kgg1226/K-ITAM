'use client'

import { useState, type ReactNode } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { BulkBar } from '@/core/ui/bulk-bar'
import { showDate } from '@/core/ui/date'
import type { PersonLicenseRowDto } from '../dto'
import { ko } from '../locales/ko'
import { ReleaseButton } from './release-button'
import { softwareHref } from '@/core/ui/links'

/** 한 줄 — dto 의 줄에 부여 근거 꼬리표 글자를 서버가 붙여 준다 */
export type PersonAccountRow = PersonLicenseRowDto & { basisLabel: string; basisHref?: string | null }

/**
 * 임직원 상세 › 보유 계정 표(screens.md "임직원 상세", 03-decisions 13-23 (나)). 해제할 수 있는 줄마다 체크칸 — 고르면 표 위에
 * 일괄 처리 막대(03-decisions ⑩ S-5). "해제" 는 줄 끝 "해제" 와 같은 요청(`DELETE /api/account/accounts/{id}`)을 **건마다** 보내고
 * (한 건이 트랜잭션 하나 — 03-flows "여러 건을 한 번에"), 막힌 것만 소프트웨어 이름과 함께 알린다.
 * 플랜은 글자 + 소프트웨어 상세 링크 — 플랜을 바꾸는 곳은 소프트웨어 상세 하나다(S-6).
 */
export function PersonAccountRows({ rows, locale, empty = null }: {
  rows: PersonAccountRow[]
  locale: string
  /** 계정이 없을 때 표 자리에 그릴 안내(13-411) — 모두 해제한 뒤에도 이 조각과 완료 안내가 남도록 부모는 조각을 빼지 않고 이것을 넘긴다 */
  empty?: ReactNode
}) {
  const router = useRouter()
  const [checked, setChecked] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState('')
  const [error, setError] = useState('')
  const pickable = rows.some((r) => r.canRelease)
  // 서버가 새 줄을 주면(해제 뒤) 사라진 줄의 고름은 버린다
  const live = checked.filter((id) => rows.some((r) => r.id === id && r.canRelease))

  function toggle(id: string, on: boolean) {
    setChecked((prev) => (on ? [...new Set([...prev, id])] : prev.filter((x) => x !== id)))
    setDone('')
  }

  async function releaseMany() {
    setBusy(true); setError(''); setDone('')
    const failed: string[] = []
    let ok = 0
    for (const id of live) {
      const row = rows.find((r) => r.id === id)
      if (!row) continue
      // 해제도 version 을 받는다 — 줄 끝 "해제" 와 같은 요청이다
      const res = await fetch(`/api/account/accounts/${id}`, {
        method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ version: row.version }),
      })
      if (res.ok) { ok += 1; continue }
      const j = await res.json().catch(() => ({ message: ko.failed }))
      failed.push(`${row.softwareName}: ${j.message ?? ko.failed}`)
    }
    setBusy(false)
    if (failed.length > 0) setError(failed.join(' · '))
    if (ok > 0) {
      setDone(ko.releasedMany(ok))
      setChecked([])
      router.refresh()
    }
  }

  return (
    <>
      {live.length > 0 && (
        <BulkBar count={live.length} onClear={() => setChecked([])}>
          <button type="button" className="btn btn--danger" disabled={busy} onClick={releaseMany}>{ko.release}</button>
        </BulkBar>
      )}
      {/* 결과는 막대가 사라진 뒤에도 남는다 — 됨은 status, 막힘은 alert(4.1.3). status 자리는 빈 목록 안내와 바꾸는 조건의 바깥에 처음부터 둔다(13-411) */}
      <div role="status">{done && <p className="field-done">{done}</p>}</div>
      {error && <p className="field-error" role="alert">{error}</p>}
      {empty ?? (
      <div className="person-card__scroll">
        <table className="person-card__table">
          <thead>
            <tr>
              {pickable && <th scope="col" className="person-card__pick"><span className="sr-only">{ko.pick}</span></th>}
              <th scope="col">{ko.personColSoftware}</th><th scope="col">{ko.colPlan}</th>
              <th scope="col">{ko.personColAssigned}</th><th scope="col" title={ko.personColBasisHelp}>{ko.personColBasis}</th>
              <th scope="col"><span className="sr-only">{ko.release}</span></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id} className={live.includes(r.id) ? 'is-picked' : undefined}>
                {pickable && (
                  <td className="person-card__pick">
                    {r.canRelease && (
                      <input
                        type="checkbox" aria-label={ko.pickAccount(r.softwareName)}
                        checked={live.includes(r.id)} disabled={busy} onChange={(e) => toggle(r.id, e.target.checked)}
                      />
                    )}
                  </td>
                )}
                <td><Link href={softwareHref(locale, r.softwareId)}>{r.softwareName}</Link></td>
                <td>
                  {/* 기본 플랜 하나뿐이면 이름이 빈 글자로 온다 — 칸을 비운다(13-127) */}
                  {r.planName === undefined || r.planName === null
                    ? '—'
                    : r.planName === '' ? null
                      : <Link className="person-card__plan" href={softwareHref(locale, r.softwareId)}>{r.planName}</Link>}
                </td>
                <td className="tnum">{showDate(r.assignedOn)}</td>
                <td>
                  <span className={r.basis === 'INDIVIDUAL' ? 'tag' : 'tag tag--pending'}>
                    {r.basisHref ? <Link href={r.basisHref}>{r.basisLabel}</Link> : r.basisLabel}
                  </span>
                </td>
                <td>{r.canRelease && <ReleaseButton id={r.id} version={r.version} label={`${r.softwareName} ${ko.release}`} />}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      )}
    </>
  )
}
