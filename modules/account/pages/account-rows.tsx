'use client'

import { useEffect, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import type { AccountDto, JobRolePickDto } from '../dto'
import { ko } from '../locales/ko'
import { JobRolePick } from './job-role-pick'

type PlanOpt = { id: string; softwareId: string; name: string }

/** 플랜별 묶음 하나. `planId` 가 null 이면 플랜 없는 계정(관리 전용)이다. */
type Group = { key: string; title: string | null; rows: AccountDto[] }

/**
 * 플랜별로 나눈다(screens.md 소프트웨어 상세 — 04-usage-feedback 19). 플랜 순서는 받은 `plans` 의 순서,
 * 플랜 없음은 맨 뒤. 계정이 없는 플랜은 묶음을 만들지 않는다 — 플랜별 좌석은 플랜 블록이 이미 보여 준다.
 */
function byPlan(rows: AccountDto[], plans: PlanOpt[]): Group[] {
  const order = [...plans.map((p) => p.id), null]
  return order
    .map((id) => ({
      key: id ?? 'none',
      title: id ? (plans.find((p) => p.id === id)?.name ?? '') : ko.noPlanOption,
      rows: rows.filter((r) => (r.planId ?? null) === id),
    }))
    .filter((g) => g.rows.length > 0)
}

/**
 * 계정 표. **관리자 여부와 좌석 소비는 따로 켠다** — 별개 축이다(03-flows 10).
 * 관리자라서 좌석을 안 쓰는 경우도, 관리자이면서 쓰는 경우도 있다.
 *
 * **계정 표는 이것 하나다.** 계정 관리와 소프트웨어 상세(`cost` 의 화면, `account/ui.ts` 로 연다)가 함께 쓴다 —
 * 표를 둘이 따로 그리면 한쪽에만 기능이 생긴다(04-usage-feedback 18 · 20).
 *
 * @param groupByPlan 플랜별로 나눠 묶음마다 이용자 수를 단다(소프트웨어 상세)
 * @param showSoftware 소프트웨어 열. 한 소프트웨어의 화면에서는 끈다
 * @param jobRoles 주면 "직무로 고르기" 가 나온다. **한 소프트웨어의 계정만 담긴 표에만 준다** —
 *   여러 소프트웨어가 섞인 표에서 직무로 고르면 그 사람들의 모든 계정이 골라져 뜻한 것보다 많이 풀린다(03-flows 10).
 * @param readOnly **조회 전용**(03-decisions ⑩ S-6, 계정 목록) — 플랜 · 관리자 · 좌석 · 상태를 고치는 칸이 없고 글자로만 보인다.
 *   고치는 일은 소프트웨어 상세의 같은 표에서 한다. 행 끝에는 **처리할 줄에만** 버튼 — 사용자가 퇴사한 계정은 "회수 완료"(해제),
 *   책임자가 퇴사한 공용 계정은 "책임자 지정"(공용계정 화면). 그 밖의 줄에는 버튼이 없다.
 */
export function AccountRows({
  rows, plans, canWrite, showPerson, showSoftware = true, groupByPlan = false, jobRoles, readOnly = false,
}: {
  rows: AccountDto[]
  plans: PlanOpt[]
  canWrite: boolean
  showPerson: boolean
  showSoftware?: boolean
  groupByPlan?: boolean
  jobRoles?: JobRolePickDto[]
  readOnly?: boolean
}) {
  const router = useRouter()
  const locale = (useParams().locale as string) ?? 'ko'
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
    if (!res.ok) {
      setBusy('')
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      setPatched((prev) => {
        const next = { ...prev }
        delete next[a.id]
        return next
      })
      return
    }
    // 새 값이 닿은 뒤에 컨트롤을 푼다. 먼저 풀면 두 번째 클릭이 낡은 version 으로 나가
    // "다른 사람이 먼저 고쳤습니다" 가 뜬다 — 혼자 쓰는 시스템에서 틀린 안내다.
    await router.refresh()
    setBusy('')
  }

  /** 일괄 해제. 한 건이 막혀도 나머지는 해제한다 — 어디까지 됐는지 알려준다. */
  const [checked, setChecked] = useState<string[]>([])
  const [bulkDone, setBulkDone] = useState('')

  // 직무로 고를 수 있는 계정 — 해제되지 않은 개인 계정이고, 사용자가 어느 직무의 재직자다.
  const open = rows.filter((r) => r.status !== 'RELEASED' && !r.isShared && r.personId)
  const inRole = new Set((jobRoles ?? []).flatMap((r) => r.activePersonIds))
  const outsideCount = open.filter((r) => !inRole.has(r.personId!)).length

  /** 직무의 재직자가 든 계정을 더한다. 이미 고른 것은 그대로 — 고른 뒤 빼고 더할 수 있다. */
  function pickJobRole(role: JobRolePickDto) {
    const members = new Set(role.activePersonIds)
    const ids = open.filter((r) => members.has(r.personId!)).map((r) => r.id)
    setChecked((prev) => [...new Set([...prev, ...ids])])
    setError('')
    setBulkDone(ko.jobRoleAccountsPicked(role.name, ids.length))
  }

  async function releaseMany() {
    setBusy('bulk')
    setError('')
    setBulkDone('')
    const failed: string[] = []
    for (const id of checked) {
      // 해제도 version 을 받는다. 본문 없이 보내면 400 이 돌아온다.
      const row = rows.find((r) => r.id === id)
      if (!row) continue
      const res = await fetch(`/api/account/accounts/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: row.version }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({ message: ko.failed }))
        // 막힌 사람만 알린다. 누구의 어느 계정인지 둘 다 적는다 — 한 사람이 여러 계정을 들 수 있다.
        const who = [row.personName ?? row.sharedAccountResponsibleName, row.softwareName].filter(Boolean).join(' · ')
        failed.push(`${who}: ${j.message ?? ko.failed}`)
      }
    }
    setBusy('')
    const ok = checked.length - failed.length
    if (failed.length > 0) setError(failed.join(' · '))
    if (ok > 0) {
      setBulkDone(ko.releasedMany(ok))
      setChecked([])
      router.refresh()
    }
  }

  async function release(a: AccountDto) {
    setBusy(a.id)
    setError('')
    const res = await fetch(`/api/account/accounts/${a.id}`, {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ version: a.version }),
    })
    setBusy('')
    if (!res.ok) {
      const j = await res.json().catch(() => ({ message: ko.failed }))
      setError(j.message ?? ko.failed)
      return
    }
    router.refresh()
  }

  const groups: Group[] = groupByPlan ? byPlan(rows, plans) : [{ key: 'all', title: null, rows }]
  // 묶음 머리 행이 표 너비를 다 덮게 열 수를 센다
  const cols = 6 + (canWrite ? 2 : 0) + (showPerson ? 1 : 0) - (showSoftware ? 0 : 1)

  /**
   * 조회 전용 표의 상태 칸 하나(S-6, 정본 Ex04) — 처리할 일이 먼저 보인다. 말은 용어집 그대로: 회수 필요(사용자 퇴사) ·
   * 새 책임자 지정 필요(공용 계정 책임자 퇴사) · 관리 전용(플랜 없이 좌석을 쓰지 않음, 03-flows 10) · 계정 상태(활성 · 비활성 · 해제됨).
   * 관리자 계정이면 "관리자" 꼬리표를 덧붙인다 — 관리자 · 좌석 칸이 없는 대신이다.
   */
  const statusTags = (a: AccountDto) => {
    const main =
      a.reclaim === 'HOLDER_LEFT' ? <span className="tag tag--warn">{ko.reclaimNeeded}</span>
      : a.reclaim === 'RESPONSIBLE_LEFT' ? <span className="tag tag--pending">{ko.needNewOwner}</span>
      : a.status === 'ACTIVE' && a.planId === null && !a.consumesSeat ? <span className="tag tag--quiet">{ko.accountViewAdmin}</span>
      : <span className={`tag${a.status === 'RELEASED' ? ' tag--quiet' : a.status === 'ACTIVE' ? ' tag--ok' : ''}`}>{ko.accountStatus[a.status]}</span>
    return (
      <>
        {main}
        {a.isAdmin && a.status !== 'RELEASED' && <span className="tag tag--quiet">{ko.colAdmin}</span>}
      </>
    )
  }

  /** 조회 전용 표의 행 끝 — 처리할 줄에만(S-6). 사용자가 퇴사한 계정의 "회수 완료" 는 해제다(03-flows 10 "회수 대기"). */
  const rowAction = (a: AccountDto) =>
    a.reclaim === 'HOLDER_LEFT' ? (
      <button type="button" className="btn" disabled={busy === a.id} onClick={() => release(a)} title={ko.reclaimDoneHint}>
        {ko.reclaimDone}
      </button>
    ) : a.reclaim === 'RESPONSIBLE_LEFT' ? (
      // 할 일만 적고 갈 곳이 없으면 찾아다니게 된다. 조치 화면으로 보낸다(회수 대기 묶음과 같다)
      <Link className="btn" href={`/${locale}/accounts/shared`}>{ko.pickOwner}</Link>
    ) : null

  const renderReadOnly = (a: AccountDto) => {
    const released = a.status === 'RELEASED'
    return (
      <tr key={a.id} className={released ? 'is-archived' : undefined}>
        {canWrite && (
          <td>
            {!released && (
              <input
                type="checkbox"
                aria-label={`${a.softwareName} ${a.personName ?? ''} ${ko.pick}`}
                checked={checked.includes(a.id)}
                onChange={() => setChecked((prev) => (prev.includes(a.id) ? prev.filter((x) => x !== a.id) : [...prev, a.id]))}
              />
            )}
          </td>
        )}
        {showPerson && (
          <td>
            {a.isShared ? (
              <>
                <span className="tag tag--quiet">{ko.shared}</span>
                <span className="accounts__responsible">{a.sharedAccountResponsibleName ?? '—'}</span>
              </>
            ) : (
              <>
                {a.personName ?? '—'}
                {a.reclaim === 'HOLDER_LEFT' && <span className="accounts__left"> {ko.personLeftMark}</span>}
              </>
            )}
          </td>
        )}
        {showSoftware && <td>{a.softwareName}</td>}
        <td className="accounts__login">{a.loginId ?? '—'}</td>
        <td>{a.planName ?? (a.planId === null ? ko.noPlanOption : '—')}</td>
        <td className="accounts__status">{statusTags(a)}</td>
        {canWrite && <td className="num">{!released && rowAction(a)}</td>}
      </tr>
    )
  }

  const renderRow = (row: AccountDto) => {
    const a = { ...row, ...patched[row.id] }
    const released = a.status === 'RELEASED'
    const mine = plans.filter((p) => p.softwareId === a.softwareId)
    return (
      <tr key={a.id} className={released ? 'is-archived' : undefined}>
        {canWrite && (
          <td>
            {!released && (
              <input
                type="checkbox"
                aria-label={`${a.softwareName} ${a.personName ?? ''} ${ko.pick}`}
                checked={checked.includes(a.id)}
                onChange={() =>
                  setChecked((prev) =>
                    prev.includes(a.id)
                      ? prev.filter((x) => x !== a.id)
                      : [...prev, a.id],
                  )
                }
              />
            )}
          </td>
        )}
        {showPerson && (
          <td>
            {a.isShared ? (
              <>
                <span className="tag tag--quiet">{ko.shared}</span>
                <span className="accounts__responsible">{a.sharedAccountResponsibleName ?? '—'}</span>
              </>
            ) : (
              (a.personName ?? '—')
            )}
          </td>
        )}
        {showSoftware && <td>{a.softwareName}</td>}
        <td>
          {canWrite && !released ? (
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
          {canWrite && !released ? (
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
          {canWrite && !released ? (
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
          {canWrite && !released ? (
            <select
              aria-label={ko.colStatus}
              value={a.status} disabled={busy === a.id}
              onChange={(e) => patch(a, { status: e.target.value })}
            >
              <option value="ACTIVE">{ko.accountStatus.ACTIVE}</option>
              <option value="SUSPENDED">{ko.accountStatus.SUSPENDED}</option>
            </select>
          ) : (
            <span className={`tag${released ? ' tag--quiet' : ''}`}>
              {ko.accountStatus[a.status]}
            </span>
          )}
        </td>
        {canWrite && (
          <td className="num">
            {!released && (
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
  }

  return (
    <>
      {canWrite && jobRoles && open.length > 0 && (
        <JobRolePick
          jobRoles={jobRoles}
          onPick={pickJobRole}
          outside={outsideCount > 0 ? ko.jobRoleAccountsOutside(outsideCount) : ''}
        />
      )}
      {canWrite && checked.length > 0 && (
        <div className="accounts__bulk">
          <span>{ko.picked(checked.length)}</span>
          <button type="button" className="btn" disabled={busy === 'bulk'} onClick={releaseMany}>
            {ko.releaseMany}
          </button>
          <button type="button" className="btn" onClick={() => setChecked([])}>
            {ko.clearPick}
          </button>
        </div>
      )}
      {bulkDone && <p className="field-done">{bulkDone}</p>}
      {error && <p className="field-error">{error}</p>}
      <div className="table-scroll" {...(readOnly ? { role: 'region', 'aria-label': ko.accountTitle, tabIndex: 0 } : {})}>
        {readOnly ? (
          <table className="accounts accounts--read">
            <thead>
              <tr>
                {canWrite && <th className="accounts__pick-col">{ko.pick}</th>}
                {showPerson && <th>{ko.colPerson}</th>}
                {showSoftware && <th>{ko.colSoftware}</th>}
                <th>{ko.colLoginId}</th>
                <th>{ko.colPlan}</th>
                <th>{ko.colStatus}</th>
                {canWrite && <th><span className="sr-only">{ko.rowActionCol}</span></th>}
              </tr>
            </thead>
            <tbody>{rows.map(renderReadOnly)}</tbody>
          </table>
        ) : (
        <table className="accounts">
          <thead>
            <tr>
              {canWrite && <th className="accounts__pick-col">{ko.pick}</th>}
              {showPerson && <th>{ko.colPerson}</th>}
              {showSoftware && <th>{ko.colSoftware}</th>}
              <th>{ko.colPlan}</th>
              <th>{ko.colLoginId}</th>
              <th>{ko.colAdmin}</th>
              <th>{ko.colSeat}</th>
              <th>{ko.colStatus}</th>
              {canWrite && (
                <th>
                  <span className="sr-only">{ko.release}</span>
                </th>
              )}
            </tr>
          </thead>
          {groups.map((g) => (
            <tbody key={g.key}>
              {g.title !== null && (
                <tr className="accounts__group">
                  <th colSpan={cols} scope="rowgroup">
                    {g.title}
                    <span className="count">{g.rows.length}</span>
                  </th>
                </tr>
              )}
              {g.rows.map(renderRow)}
            </tbody>
          ))}
        </table>
        )}
      </div>
      <p className="accounts__note">{readOnly ? ko.readOnlyNote : ko.seatNote}</p>
    </>
  )
}
