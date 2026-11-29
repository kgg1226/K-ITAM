'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { AssignChoicesDto, JobRolePickDto } from '../dto'
import { ko } from '../locales/ko'
import { sendAssign } from './assign-send'
import { JobRolePick } from './job-role-pick'

type Opt = { id: string; name: string }

/**
 * 계정 할당. **여러 사람에게 한 번에 붙일 수 있다** — screens.md 의 일괄 할당이다.
 * 좌석을 넘겨도 막지 않고 넘긴 수를 알려준다(03-flows 10).
 *
 * 사람 목록 위에 이름 검색 · 전체 선택 · 전체 해제가 있다(04-usage-feedback 15). **전체 선택은 검색으로
 * 좁힌 목록에만 걸린다** — 보이지 않는 사람이 함께 골라지지 않게. 화면 안의 일이라 service 는 그대로다.
 *
 * **직무로 고른다**(17). 직무를 고르면 그 직무의 재직자가 체크된 채 더해진다 — 이미 고른 사람은 그대로다.
 * 직무로 들어오지 않는 사람(직무 없는 재직자 · 휴직자)은 수를 적고 이름으로 더하게 한다.
 *
 * **이 묶음은 하나다.** 소프트웨어 현황·상세(`cost`)와 계정 관리가 `ui.ts` 로 가져다 쓴다(03-flows 10).
 *
 * 관리자 여부와 좌석 소비는 별개 축이라 각각 켠다. 관리 전용 계정은 플랜 없이
 * 좌석을 끄고 만든다.
 */
export function AssignBlock({
  softwareId, plans, choices, closeHref, planFirst = false,
}: {
  softwareId: string
  plans: Opt[]
  /** 고를 사람과 직무별 재직자. `getAssignChoices` 가 만든 것을 그대로 받는다. */
  choices: AssignChoicesDto
  /**
   * 주면 **처음부터 펼친 채** 그리고, "취소" 가 이 주소로 간다 — 소프트웨어 목록의 우측 할당 영역(S-7)처럼
   * 여닫기를 주소(`?assign=`)가 맡는 곳. 없으면 지금처럼 "계정 할당" 단추로 연다.
   */
  closeHref?: string
  /**
   * 플랜 칸을 사람 고르기보다 **앞에** 둔다 — 계정 관리 머리 "계정 할당" 칸의 순서(소프트웨어 → 플랜 → 사용자,
   * 03-decisions 13-47). 다른 화면은 지금대로 사람 먼저다. 칸 · 보내는 값은 같다.
   */
  planFirst?: boolean
}) {
  const people = choices.people
  const uid = useId()
  const router = useRouter()
  const [open, setOpen] = useState(closeHref !== undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const [picked, setPicked] = useState<string[]>([])
  const [planId, setPlanId] = useState('')
  const [isAdmin, setIsAdmin] = useState(false)
  const [consumesSeat, setConsumesSeat] = useState(true)
  const [loginId, setLoginId] = useState('')
  const [query, setQuery] = useState('')

  // 이름으로 좁힌다. 빈칸과 대소문자를 가리지 않는다.
  const q = query.trim().toLowerCase()
  const shown = q ? people.filter((p) => p.name.toLowerCase().includes(q)) : people

  function toggle(id: string) {
    setPicked((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]))
  }

  /** 보이는 사람만 더한다. 이미 고른 사람(검색 밖 포함)은 그대로 둔다. */
  function pickShown() {
    setPicked((prev) => [...new Set([...prev, ...shown.map((p) => p.id)])])
  }

  /** 직무의 재직자를 더한다. 이미 고른 사람은 그대로 — 직무 둘을 차례로 고르면 합쳐진다. */
  function pickJobRole(role: JobRolePickDto) {
    setPicked((prev) => [...new Set([...prev, ...role.activePersonIds])])
    setDone(ko.jobRolePeoplePicked(role.name, role.activePersonIds.length))
  }

  const outside =
    choices.activeWithoutJobRole + choices.onLeave > 0
      ? ko.jobRolePeopleOutside(choices.activeWithoutJobRole, choices.onLeave)
      : ''

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (picked.length === 0) {
      setError(ko.pickPerson)
      return
    }
    setBusy(true)
    setError('')
    setDone('')

    // 한 사람씩 보낸다. 한 건이 막혀도 나머지는 붙는다 — 어디까지 됐는지 알려준다.
    const failed: string[] = []
    let over = 0
    for (const personId of picked) {
      const r = await sendAssign({
        softwareId,
        planId: planId || null,
        personId,
        isAdmin,
        consumesSeat,
        // 식별자는 여러 명에게 같은 값을 붙일 수 없다. 한 명일 때만 보낸다.
        loginId: picked.length === 1 ? loginId.trim() || null : null,
      })
      if (!r.ok) {
        failed.push(`${people.find((p) => p.id === personId)?.name ?? personId}: ${r.message}`)
        continue
      }
      if (r.over > 0) over = r.over
    }

    setBusy(false)
    if (failed.length > 0) setError(failed.join(' · '))
    const ok = picked.length - failed.length
    if (ok > 0) {
      setDone(over > 0 ? ko.assignedOver(ok, over) : ko.assigned(ok))
      setPicked([])
      setLoginId('')
      router.refresh()
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {ko.assign}
      </button>
    )
  }

  const planField = (
    <div>
      <label htmlFor={`${uid}-plan`}>{ko.colPlan}</label>
      <select id={`${uid}-plan`} value={planId} onChange={(e) => setPlanId(e.target.value)}>
        <option value="">{ko.noPlanOption}</option>
        {plans.map((p) => (
          <option key={p.id} value={p.id}>
            {p.name}
          </option>
        ))}
      </select>
    </div>
  )

  return (
    <form className="assign" onSubmit={submit}>
      {planFirst && <div className="inline-form">{planField}</div>}
      <fieldset>
        <legend>{ko.pickPeople}</legend>
        {people.length > 0 && (
          <div className="assign__tools">
            <input
              type="search" aria-label={ko.searchPeople} placeholder={ko.searchPeople}
              value={query} onChange={(e) => setQuery(e.target.value)} maxLength={60}
            />
            <button type="button" className="btn" disabled={shown.length === 0} onClick={pickShown}>
              {ko.pickAll}
            </button>
            <button type="button" className="btn" disabled={picked.length === 0} onClick={() => setPicked([])}>
              {ko.unpickAll}
            </button>
            <span className="assign__count">{ko.picked(picked.length)}</span>
          </div>
        )}
        {people.length > 0 && <JobRolePick jobRoles={choices.jobRoles} onPick={pickJobRole} outside={outside} />}
        <div className="shared-card__people">
          {people.length === 0 ? (
            <p className="empty">{ko.noPeople}</p>
          ) : shown.length === 0 ? (
            <p className="empty">{ko.noSearchHit}</p>
          ) : (
            shown.map((p) => (
              <label key={p.id} className="inline-check">
                <input type="checkbox" checked={picked.includes(p.id)} onChange={() => toggle(p.id)} />
                {p.name}
              </label>
            ))
          )}
        </div>
      </fieldset>

      <div className="inline-form">
        {!planFirst && planField}
        {picked.length === 1 && (
          <div>
            <label htmlFor={`${uid}-login`}>{ko.colLoginId}</label>
            <input
              id={`${uid}-login`} maxLength={120} value={loginId}
              onChange={(e) => setLoginId(e.target.value)}
            />
          </div>
        )}
        <label className="inline-check">
          <input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />
          {ko.colAdmin}
        </label>
        <label className="inline-check">
          <input
            type="checkbox" checked={consumesSeat}
            onChange={(e) => setConsumesSeat(e.target.checked)}
          />
          {ko.colSeat}
        </label>
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {ko.assign}
        </button>
        {closeHref !== undefined ? (
          <Link className="btn" href={closeHref} scroll={false}>{ko.cancel}</Link>
        ) : (
          <button
            type="button" className="btn"
            onClick={() => {
              setOpen(false)
              setError('')
              setDone('')
            }}
          >
            {ko.cancel}
          </button>
        )}
      </div>

      <p className="form-help">{ko.assignHelp}</p>
      {done && <p className="field-done">{done}</p>}
      {error && <p className="field-error">{error}</p>}
    </form>
  )
}
