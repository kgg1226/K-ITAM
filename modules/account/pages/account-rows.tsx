'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { PersonSub } from '@/core/ui/person-sub'
import { withPersonSub } from '@/core/domain/person-sub'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { BulkBar } from '@/core/ui/bulk-bar'
import { showDate } from '@/core/ui/date'
import { SeatCheckRow } from './seat-check-row'
import type { AccountDto, AccountPickDto, JobRolePickDto, SeatChecksDto } from '../dto'
import { ko } from '../locales/ko'
import { accountPool, livePicks, pickByJobRole } from '../rules'
import { JobRolePick } from './job-role-pick'
import { personHref, sharedAccountsHref, softwareHref } from '@/core/ui/links'

type PlanOpt = { id: string; softwareId: string; name: string }

/**
 * 계정 표. **관리자 여부와 좌석 소비는 따로 켠다** — 별개 축이다(03-flows 10).
 * 관리자라서 좌석을 안 쓰는 경우도, 관리자이면서 쓰는 경우도 있다.
 *
 * **계정 표는 이것 하나다.** 계정 관리와 소프트웨어 상세(`cost` 의 화면, `account/ui.ts` 로 연다)가 함께 쓴다 —
 * 표를 둘이 따로 그리면 한쪽에만 기능이 생긴다(04-usage-feedback 18 · 20).
 *
 * @param showPlan 플랜 열(소프트웨어 상세, 03-decisions 13-64) — 목록 하나에 플랜을 열로 보인다. 예전의 플랜 묶음 · 묶음 머리는
 *   없앴고, 좌석 · 갱신 · 근거는 그 화면의 플랜 요약 표가 보인다. 플랜으로 좁히는 것은 그 화면의 칩(주소 질의)이다
 * @param showSoftware 소프트웨어 열. 한 소프트웨어의 화면에서는 끈다
 * @param jobRoles 주면 "직무로 고르기" 가 나온다. **한 소프트웨어의 계정만 담긴 표에만 준다** —
 *   여러 소프트웨어가 섞인 표에서 직무로 고르면 그 사람들의 모든 계정이 골라져 뜻한 것보다 많이 풀린다(03-flows 10).
 * @param pool 고를 수 있는 계정의 가벼운 목록 — **쪽을 나눈 표에 준다**(소프트웨어 상세, 03-decisions 13-82). 주면 고른 줄이 쪽을
 *   넘겨도 남고(막대에 "다른 쪽에서 고른 m개 포함"), 직무로 고르기 · 여러 명 해제가 다른 쪽의 계정까지 닿는다. 선택을 언제 비울지는
 *   부르는 쪽이 `key` 로 정한다(칩 · 검색이 바뀌면 다른 목록). 주지 않으면 지금 표의 줄이 전부다
 * @param readOnly **조회 전용**(03-decisions ⑩ S-6, 계정 목록) — 플랜 · 관리자 · 좌석 · 상태를 고치는 칸이 없고 글자로만 보인다.
 *   고치는 일은 소프트웨어 상세의 같은 표에서 한다. 행 끝에는 **처리할 줄에만** 버튼 — 사용자가 퇴사한 계정은 "회수 완료"(해제),
 *   책임자가 퇴사한 공용 계정은 "관리 책임자 지정"(공용계정 화면). 그 밖의 줄에는 버튼이 없다.
 *   체크칸도 **"회수 필요" 줄에만** — 일괄 막대는 "고른 n건 회수 완료"(해제, 03-decisions 13-47). 직무로 고르기는 주지 않는다.
 *
 * **쓰는 모양**(소프트웨어 상세, 03-decisions 13-36 · 13-64)의 열 — 사용자(이름 · 이메일) · 직무 · 로그인 아이디 · 플랜 · 좌석 ·
 * 할당일, 행 끝 "해제" 와 ⋯. 관리자 · 상태 · 플랜 바꾸기는 ⋯ 안에 있다(열에서 빠진 일을 잃지 않게).
 * 관리자 계정은 사용자 옆 "관리자" 꼬리표, 활성이 아니면 상태 꼬리표.
 * **공용 계정 줄**(소프트웨어 상세의 "공용" 칩)은 고르기 · 해제 · ⋯ 없이 줄 끝에 "공용 계정에서 관리" — 접근자 · 책임자를 함께
 * 다루는 공용 계정 화면으로 보낸다.
 */
/** 사람 이름 — id 가 있으면 임직원 상세로(step-U 연결 이동 표). 이름과 id 는 서버가 같은 판정으로 싣는다 */
function nameLink(locale: string, id: string | null, name: string | null): ReactNode {
  if (!name) return '—'
  return id ? <Link href={personHref(locale, id)}>{name}</Link> : name
}

/**
 * 사용자 칸의 전체 글(리뷰 R-63 라 · R-65 마) — 칸이 말줄임해도 마우스를 올리면 다 보인다. 공유 계정은 책임자 이름,
 * 개인 계정은 "이름 (조직 · 직책)" 에 메일(보일 때만, `withMail`)을 붙인다. 보조 글은 같은 이름일 때만 온다(R-57)
 */
function whoTitle(a: AccountDto, withMail = false): string | undefined {
  if (a.isShared) return a.sharedAccountResponsibleName ?? undefined
  if (!a.personName) return undefined
  const name = withPersonSub(a.personName, a.personSub)
  return withMail && a.personEmail ? `${name} · ${a.personEmail}` : name
}

/** 막힌 계정을 알릴 때의 이름 — 누구의 어느 계정인지 둘 다 적는다(한 사람이 여러 계정을 들 수 있다) */
function whoOf(a: AccountDto): string {
  return [a.personName ?? a.sharedAccountResponsibleName, a.softwareName].filter(Boolean).join(' · ')
}

export function AccountRows({
  rows, plans, canWrite, showPerson, showSoftware = true, showPlan = false, jobRoles, pool, readOnly = false, seatSyncOn = null, seat = null, empty = null,
}: {
  rows: AccountDto[]
  plans: PlanOpt[]
  canWrite: boolean
  showPerson: boolean
  showSoftware?: boolean
  showPlan?: boolean
  jobRoles?: JobRolePickDto[]
  pool?: AccountPickDto[]
  readOnly?: boolean
  /** 업무 도구 마지막 성공 수집일 — "연동에 없음" 태그 title(13-349 보완). 연동이 없으면 null */
  seatSyncOn?: string | null
  /** 확인 필요의 업무 도구 줄(사람 없음 · 이메일 중복) — 조회 전용 표 끝에 같은 열로 그린다. 연결할 사람 목록과 함께 */
  seat?: { rows: SeatChecksDto['rows']; pickSource: string } | null
  /**
   * 목록이 비었을 때 표 자리에 그릴 안내(13-411). 부모가 빈 목록이면 넘긴다 — 이 조각이 빈 목록에서도 그대로 남아야
   * 모두 해제한 뒤에도 완료 안내(`role="status"`)가 같은 자리에 남는다. 부모가 조건으로 이 조각을 빼면 상태가 함께 사라진다
   */
  empty?: ReactNode
}) {
  const router = useRouter()
  const locale = (useParams().locale as string) ?? 'ko'
  const [busy, setBusy] = useState('')
  const [error, setError] = useState('')

  /**
   * 누른 자리를 **바로** 바꿔 보여준다. 서버 왕복을 기다리면 체크가 잠깐 되돌아가
   * 눌리지 않은 것처럼 보인다. 실패하면 원래대로 돌린다.
   */
  // 덧칠은 그것을 칠한 때의 서버 값(`key`)에 묶는다 — 서버 값이 새로 오면 그리는 자리에서 버려진다. 그러지 않으면 다른 곳에서
  // 바뀐 값을 가린다. 효과(useEffect)에서 지우면 한 번 더 그리게 되어 React 가 막는다(react-hooks/set-state-in-effect)
  const rowsKey = rows.map((r) => `${r.id}:${r.version}`).join(',')
  const [paint, setPaint] = useState<{ key: string; map: Record<string, Partial<AccountDto>> }>({ key: rowsKey, map: {} })
  const patched = paint.key === rowsKey ? paint.map : {}
  const setPatched = (f: (prev: Record<string, Partial<AccountDto>>) => Record<string, Partial<AccountDto>>) =>
    setPaint((prev) => ({ key: rowsKey, map: f(prev.key === rowsKey ? prev.map : {}) }))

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
  /**
   * 행 끝 ⋯ 로 연 줄 — 그 줄 바로 아래에 관리자 · 상태 · 플랜 바꾸기 칸이 열린다(13-36). 떠오르는 메뉴로 두지 않는다 —
   * 표가 가로로 넘치면 스크롤 상자가 메뉴를 자르기 때문이다. 한 번에 한 줄만 연다.
   */
  const [rowOpen, setRowOpen] = useState<string | null>(null)

  // 직무로 고를 수 있는 계정 — 해제되지 않은 개인 계정이고, 사용자가 어느 직무의 재직자다. 가벼운 목록을 받았으면
  // 쪽과 관계없이 그 목록 전체에서, 아니면 지금 표의 줄에서 고른다(13-82)
  const open = pool ?? accountPool(rows)

  // 고른 것 가운데 지금도 목록에 있는 것만 센다 — 해제됐거나 다른 사람이 바꿔 빠진 계정은 떨어진다. 다른 쪽의 것은 막대에 적는다
  const { ids: picks, elsewhere } = livePicks(checked, pool ?? rows, rows.map((r) => r.id))
  /** 다른 쪽의 계정을 풀 때 보낼 값(version)과 막대의 플랜별 수 — 지금 쪽의 줄이 먼저다 */
  const lite = new Map<string, { planId: string | null; version: number }>((pool ?? []).map((a) => [a.id, a]))
  for (const r of rows) lite.set(r.id, r)
  /** 화면에 보인 적이 있는 계정의 이름 — 다른 쪽으로 넘어간 뒤 막힌 까닭을 알릴 때 쓴다(가벼운 목록에는 이름이 없다) */
  const seen = useRef<Record<string, string>>({})
  useEffect(() => { for (const r of rows) seen.current[r.id] = whoOf(r) }, [rows])

  /** 직무의 재직자가 든 계정을 더한다. 이미 고른 것은 그대로 — 고른 뒤 빼고 더할 수 있다. */
  function pickJobRole(role: JobRolePickDto) {
    const ids = pickByJobRole(open, role.activePersonIds)
    setChecked((prev) => [...new Set([...prev, ...ids])])
    setError('')
    setBulkDone(ko.jobRoleAccountsPicked(role.name, ids.length))
  }

  async function releaseMany() {
    setBusy('bulk')
    setError('')
    setBulkDone('')
    const failed: string[] = []
    for (const id of picks) {
      // 해제도 version 을 받는다. 본문 없이 보내면 400 이 돌아온다. 다른 쪽의 계정은 가벼운 목록의 version 을 보낸다
      const row = rows.find((r) => r.id === id)
      const res = await fetch(`/api/account/accounts/${id}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ version: lite.get(id)!.version }),
      })
      if (!res.ok) {
        const j = await res.json().catch(() => ({ message: ko.failed }))
        // 막힌 사람만 알린다. 누구의 어느 계정인지 둘 다 적는다 — 한 사람이 여러 계정을 들 수 있다.
        // 지금 쪽에 없으면 보였을 때 적어 둔 이름을, 한 번도 보인 적이 없으면 "다른 쪽의 계정" 을 적는다
        const who = row ? whoOf(row) : (seen.current[id] ?? ko.elsewhereAccount)
        failed.push(`${who}: ${j.message ?? ko.failed}`)
      }
    }
    setBusy('')
    const ok = picks.length - failed.length
    if (failed.length > 0) setError(failed.join(' · '))
    if (ok > 0) {
      setBulkDone(readOnly ? ko.reclaimedMany(ok) : ko.releasedMany(ok))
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

  // ⋯ 로 연 줄이 표 너비를 다 덮게 열 수를 센다 — 로그인 아이디 · 좌석 · 할당일 + 사용자 · 직무 + 소프트웨어 + 플랜 + 고르기 · 행 끝
  const cols = 3 + (showPerson ? 2 : 0) + (showSoftware ? 1 : 0) + (showPlan ? 1 : 0) + (canWrite ? 2 : 0)

  /**
   * 일괄 처리 막대의 덧붙임 — 고른 계정의 플랜별 수("Professional 2 · Organization 1", 시안)와, 다른 쪽에서 고른 것이 있으면
   * "다른 쪽에서 고른 m개 포함"(13-82). 플랜별 수는 다른 쪽의 것까지 센다
   */
  const pickedNote = (() => {
    if (picks.length === 0) return undefined
    const parts: string[] = []
    if (showPlan) {
      const counts = new Map<string, number>()
      for (const id of picks) {
        const planId = lite.get(id)!.planId
        const name = planId ? (plans.find((p) => p.id === planId)?.name ?? '—') : ko.noPlanOption
        counts.set(name, (counts.get(name) ?? 0) + 1)
      }
      parts.push(...[...counts].map(([n, c]) => `${n} ${c}`))
    }
    if (elsewhere > 0) parts.push(ko.pickedElsewhere(elsewhere))
    return parts.length > 0 ? parts.join(' · ') : undefined
  })()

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
        {/* 업무 도구 확인 필요 이유(13-349 보완) — "사람 없음" · "이메일 중복" 과 같은 회색 태그 */}
        {a.reclaim === 'SEAT_MISSING' && <span className="tag tag--quiet" title={ko.seatMissingTitle(seatSyncOn ? seatSyncOn.replaceAll('-', '/') : null)}>{ko.seatMissing}</span>}
        <AutoTag a={a} />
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
      <Link className="btn" href={sharedAccountsHref(locale)}>{ko.pickOwner}</Link>
    ) : a.reclaim === 'SEAT_MISSING' ? (
      // 공급자 배정에 없는 직접 넣은 · 고친 할당 — 기존 해제 그대로(13-349 보완). 그대로 두면 다음 수집 뒤에도 남는다
      <button type="button" className="btn" disabled={busy === a.id} onClick={() => release(a)}>{ko.release}</button>
    ) : null

  const renderReadOnly = (a: AccountDto) => {
    const released = a.status === 'RELEASED'
    return (
      <tr key={a.id} className={released ? 'is-archived' : undefined}>
        {canWrite && (
          <td>
            {/* 고르기는 "회수 필요" 줄에만(03-decisions 13-47) — 일괄 막대가 하는 일이 회수 완료(해제) 하나다 */}
            {!released && a.reclaim === 'HOLDER_LEFT' && (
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
          <td title={whoTitle(a)}>
            {a.isShared ? (
              <>
                <span className="tag tag--quiet">{ko.shared}</span>
                <span className="accounts__responsible">{nameLink(locale, a.sharedAccountResponsibleId, a.sharedAccountResponsibleName)}</span>
              </>
            ) : (
              <>
                {nameLink(locale, a.personId, a.personName)}
                {/* 같은 이름일 때만 "조직 · 직책"(13-135 · R-54) — 서버가 판정해 실었다 */}
                {a.personSub && <PersonSub {...a.personSub} locale={locale} />}
                {a.reclaim === 'HOLDER_LEFT' && <span className="accounts__left"> {ko.personLeftMark}</span>}
              </>
            )}
          </td>
        )}
        {showSoftware && <td><Link href={softwareHref(locale, a.softwareId)}>{a.softwareName}</Link></td>}
        <td className="accounts__login" title={a.loginId ?? undefined}>{a.loginId ?? '—'}</td>
        <td>{a.planName ?? (a.planId === null ? ko.noPlanOption : '—')}</td>
        <td className="accounts__status">{statusTags(a)}</td>
        {canWrite && <td className="num">{!released && rowAction(a)}</td>}
      </tr>
    )
  }

  /** 사용자 옆 꼬리표 — 관리자 계정은 "관리자", 활성이 아니면 상태(시안의 관리자 · 상태 열 대신, 13-36) */
  const rowTags = (a: AccountDto) => (
    <>
      {a.isAdmin && a.status !== 'RELEASED' && <span className="tag tag--quiet">{ko.colAdmin}</span>}
      {a.status !== 'ACTIVE' && (
        <span className={`tag${a.status === 'RELEASED' ? ' tag--quiet' : ' tag--warn'}`}>{ko.accountStatus[a.status]}</span>
      )}
      <AutoTag a={a} />
    </>
  )

  const renderRow = (row: AccountDto) => {
    const a = { ...row, ...patched[row.id] }
    const released = a.status === 'RELEASED'
    const mine = plans.filter((p) => p.softwareId === a.softwareId)
    const who = a.isShared ? (a.sharedAccountResponsibleName ?? '—') : (a.personName ?? a.loginId ?? '—')
    return [
      <tr key={a.id} className={released ? 'is-archived' : undefined}>
        {canWrite && (
          <td>
            {!released && !a.isShared && (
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
          <td className="accounts__who" title={whoTitle(a, true)}>
            {a.isShared ? (
              <>
                <span className="tag tag--quiet">{ko.shared}</span>
                <span className="accounts__responsible">{nameLink(locale, a.sharedAccountResponsibleId, a.sharedAccountResponsibleName)}</span>
              </>
            ) : (
              <>
                <span className="accounts__name">{nameLink(locale, a.personId, a.personName)}</span>
                {rowTags(a)}
                {/* 사용자 칸 두 줄(13-193 ⑤) — 이름 / 조직 · 직책 · 메일. 조직 · 직책은 같은 이름일 때만 서버가 싣고(리뷰 R-57),
                    이메일은 `person.email` 이 보일 때만 온다(07-permissions). 둘 다 없으면 둘째 줄이 없다 */}
                {(a.personSub || a.personEmail) && (
                  <span className="accounts__sub">
                    {a.personSub && <PersonSub {...a.personSub} locale={locale} />}
                    {a.personSub && a.personEmail && ' · '}
                    {a.personEmail && <span className="accounts__email">{a.personEmail}</span>}
                  </span>
                )}
              </>
            )}
            {a.isShared && rowTags(a)}
          </td>
        )}
        {showPerson && <td>{a.isShared ? '—' : (a.personJob ?? '—')}</td>}
        {showSoftware && <td><Link href={softwareHref(locale, a.softwareId)}>{a.softwareName}</Link></td>}
        <td className="accounts__login" title={a.loginId ?? undefined}>
          {a.loginId ?? '—'}
          {/* 사용자 칸이 없는 표(자기 계정만 보는 사람)는 꼬리표를 여기에 단다 */}
          {!showPerson && rowTags(a)}
        </td>
        {showPlan && <td>{a.planName ?? (a.planId === null ? ko.noPlanOption : '—')}</td>}
        {/* 시트 칸(13-193 ⑤) — 바로 고칠 수 있는 칸처럼 보이던 체크 칸 대신 꼬리표. 바꾸기는 줄의 ⋯ 안 "시트 사용으로 · 시트 미사용으로" */}
        <td>
          <span className={a.consumesSeat ? 'tag tag--seat' : 'tag tag--quiet'}>{a.consumesSeat ? ko.seatUse : ko.seatNotUse}</span>
        </td>
        <td className="num nowrap">{a.assignedOn ? showDate(a.assignedOn) : '—'}</td>
        {canWrite && (
          <td className="num accounts__end">
            {/* 공용 계정은 접근자 · 책임자를 함께 다루는 공용 계정 화면에서 관리한다 */}
            {!released && a.isShared && <Link className="btn btn--sm" href={sharedAccountsHref(locale)}>{ko.manageShared}</Link>}
            {!released && !a.isShared && (
              <>
                <button
                  type="button" className="btn btn--sm"
                  disabled={busy === a.id}
                  onClick={() => release(a)}
                >
                  {ko.release}
                </button>
                <button
                  type="button" className="btn btn--sm accounts__more"
                  aria-expanded={rowOpen === a.id} aria-controls={`acct-more-${a.id}`}
                  aria-label={ko.rowMore(who)}
                  onClick={() => setRowOpen((o) => (o === a.id ? null : a.id))}
                >
                  ⋯
                </button>
              </>
            )}
          </td>
        )}
      </tr>,
      // ⋯ 로 연 칸 — 관리자 표시 · 상태 · 플랜 바꾸기(열에서 빠진 일, 13-36). 고르면 바로 바꾼다(지금까지 표의 칸과 같은 요청)
      rowOpen === a.id && canWrite && !released ? (
        <tr key={`${a.id}:more`} id={`acct-more-${a.id}`} className="accounts__more-row">
          <td colSpan={cols}>
            <div className="accounts__more-body">
              {/* 시트 사용 바꾸기(13-193 ⑤) — 예전 표 칸의 체크와 같은 요청(`consumesSeat`). 새 api 없음 */}
              <button type="button" className="btn btn--sm" disabled={busy === a.id} onClick={() => patch(a, { consumesSeat: !a.consumesSeat })}>
                {a.consumesSeat ? ko.toSeatNotUse : ko.toSeatUse}
              </button>
              <button type="button" className="btn btn--sm" disabled={busy === a.id} onClick={() => patch(a, { isAdmin: !a.isAdmin })}>
                {a.isAdmin ? ko.unmarkAdmin : ko.markAdmin}
              </button>
              <button
                type="button" className="btn btn--sm" disabled={busy === a.id}
                onClick={() => patch(a, { status: a.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE' })}
              >
                {a.status === 'ACTIVE' ? ko.toSuspended : ko.toActive}
              </button>
              <label className="accounts__plan-pick">
                {ko.changePlan}
                <select
                  value={a.planId ?? ''}
                  disabled={busy === a.id}
                  onChange={(e) => patch(a, { planId: e.target.value || null })}
                >
                  <option value="">{ko.noPlanOption}</option>
                  {mine.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <button type="button" className="btn btn--sm" onClick={() => setRowOpen(null)}>{ko.closeRowMore}</button>
            </div>
          </td>
        </tr>
      ) : null,
    ]
  }

  return (
    <>
      {canWrite && jobRoles && open.length > 0 && (
        // 직무로 고를 수 없는 계정 수는 이 조각 아래가 아니라 위 직무별 막대 머리 한 곳에만 적는다(13-247, 리뷰 R-184)
        <JobRolePick jobRoles={jobRoles} onPick={pickJobRole} outside="" />
      )}
      {/* 일괄 처리 막대 하나(03-decisions ⑩ S-5) — 고른 수 · 플랜별 수 · "선택한 n개 해제" */}
      {canWrite && picks.length > 0 && (
        <BulkBar count={picks.length} note={pickedNote} onClear={() => setChecked([])}>
          {readOnly ? (
            // 조회 전용 표(계정 관리)는 회수 필요 줄만 고른다 — 막대의 일도 "회수 완료"(13-47). 줄 끝 버튼과 같은 해제다
            <button type="button" className="btn" disabled={busy === 'bulk'} onClick={releaseMany} title={ko.reclaimDoneHint}>
              {ko.reclaimMany(picks.length)}
            </button>
          ) : (
            <button type="button" className="btn btn--danger" disabled={busy === 'bulk'} onClick={releaseMany}>
              {ko.releaseMany(picks.length)}
            </button>
          )}
        </BulkBar>
      )}
      {/* 완료 안내 자리는 처음부터 있다(13-411) — 목록과 빈 목록 안내를 바꾸는 조건의 바깥. 비어 있으면 높이가 없다 */}
      <div role="status">{bulkDone && <p className="field-done">{bulkDone}</p>}</div>
      {error && <p className="field-error">{error}</p>}
      {empty ?? (
      <div className={readOnly ? 'table-scroll accounts__scroll' : 'table-scroll'} {...(readOnly ? { role: 'region', 'aria-label': ko.accountListTitle, tabIndex: 0 } : {})}>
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
                {canWrite && <th className="accounts__end-col"><span className="sr-only">{ko.rowActionCol}</span></th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(renderReadOnly)}
              {canWrite && seat?.rows.map((r) => (
                <SeatCheckRow key={`${r.provider}|${r.skuKey}|${r.email}`} row={r} pickSource={seat.pickSource} showPerson={showPerson} showSoftware={showSoftware} />
              ))}
            </tbody>
          </table>
        ) : (
        <table className="accounts">
          <thead>
            <tr>
              {canWrite && <th className="accounts__pick-col">{ko.pick}</th>}
              {showPerson && <th>{ko.colPerson}</th>}
              {showPerson && <th>{ko.colJob}</th>}
              {showSoftware && <th>{ko.colSoftware}</th>}
              <th>{ko.colLoginId}</th>
              {showPlan && <th>{ko.colPlan}</th>}
              <th>{ko.colSeat}</th>
              <th>{ko.colAssignedOn}</th>
              {canWrite && (
                <th>
                  <span className="sr-only">{ko.rowActionCol}</span>
                </th>
              )}
            </tr>
          </thead>
          <tbody>{rows.flatMap(renderRow)}</tbody>
        </table>
        )}
      </div>
      )}
    </>
  )
}

/**
 * 업무 도구 자동 반영으로 들어온 할당 줄 끝 회색 태그 "자동"(screens 계정 관리, 13-349 ④). `title` 은 "공급자 연동 · 마지막 수집 시각".
 * 직접 수정하면 서버가 `auto` 를 싣지 않아 사라진다. 해제한 줄에는 그리지 않는다
 */
function AutoTag({ a }: { a: AccountDto }) {
  if (!a.auto || a.status === 'RELEASED') return null
  const at = a.auto.syncedAt ? showDate(a.auto.syncedAt, { time: true }) : null
  return <span className="tag tag--quiet" title={ko.seatAutoTitle(ko.seatProvider[a.auto.provider], at)}>{ko.seatAuto}</span>
}
