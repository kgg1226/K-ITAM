'use client'

import { useId, useState } from 'react'
import Link from 'next/link'
import { useParams, useRouter } from 'next/navigation'
import { seatOverAfter } from '@/core/domain/seat'
import { planEditHref } from '@/core/ui/links'
import { PersonPickChips, type PickPerson } from '@/core/ui/person-pick'
import type { AssignChoicesDto, JobRolePickDto } from '../dto'
import { ko } from '../locales/ko'
import { fetchJobRolePeople, sendAssign } from './assign-send'
import { JobRolePick } from './job-role-pick'
import { SeatCapLines } from './seat-cap'

/**
 * 고를 플랜 — 좌석 수(`used` · `seatTotal`)는 이 사람에게 보일 때만 온다(`software.seats`). 없으면 넘는지를 미리 알 수 없다 —
 * 그때는 서버가 거절하고 그 문구가 오류 줄에 나온다(13-223)
 */
type Opt = { id: string; name: string; used?: number; seatTotal?: number | null; isDefault?: boolean }

/**
 * 계정 할당. **여러 사람에게 한 번에 붙일 수 있다** — screens.md 의 일괄 할당이다.
 * **넘는 할당은 막는다**(03-flows 10, 03-decisions 13-223) — 받은 좌석 수로 화면이 미리 판정하고(`seatOverAfter`), 넘게 되면
 * "{플랜} {사용}/{상한}" 을 붉게 보이고(`SeatCapLines`) "계정 할당" 을 끈다. 좌석 수가 숨김이거나 그사이 다른 사람이 할당한 경우는
 * 서버가 같은 판정으로 거절하고, 그 사람의 줄이 실패로 알려진다.
 *
 * 사람 칸은 **검색형 여러 사람 칸**(03-decisions 13-365 · 13-367 ⑤) — 재직자 전원을 그리지 않고 검색 후보(최대 20명)를 칩으로 고른다.
 * 칸 위 한 줄의 회색 텍스트 버튼 셋(04-usage-feedback 15 · 17 을 잇는다): **직무로 선택**은 고른 직무의 재직자를 칩으로 일괄 더하고
 * (이미 고른 사람은 그대로), **검색 결과 n명 추가**는 후보가 펼쳐져 있고 검색어가 있을 때만 그 후보를 더하며(검색어 없이 전원이 들어가지
 * 않게 — 그 밖에는 흐린 "전체 선택"), **전체 해제**는 칩을 비운다. 오른쪽 끝 "n명 선택". 저장 전 확인 창은 없다(해제로 되돌릴 수 있다).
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
  const uid = useId()
  const router = useRouter()
  const locale = (useParams().locale as string) ?? 'ko'
  const [open, setOpen] = useState(closeHref !== undefined)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  const [picked, setPicked] = useState<PickPerson[]>([])
  // 기본 플랜 하나뿐인 소프트웨어 — 플랜 고르기를 그리지 않고 기본 플랜으로 넣는다(03-decisions 13-127)
  const soloDefault = plans.length === 1 && plans[0]!.isDefault ? plans[0]! : null
  // 플랜 칸의 처음 값 — 유일한 플랜, 여럿이면 첫 플랜(03-decisions 13-157, 리뷰 R-65 나). "플랜 없음 + 좌석" 은 03-flows 10 이 막는
  // 조합이라 처음 값으로 두지 않는다
  const [planId, setPlanId] = useState(plans[0]?.id ?? '')
  const [isAdmin, setIsAdmin] = useState(false)
  const [consumesSeat, setConsumesSeat] = useState(true)
  // 좌석 칸은 플랜이 있을 때만 켤 수 있다 — 플랜이 없거나 "플랜 없음" 이면 끄고 잠근다(13-157). 보내는 값도 이것이다
  const seat = planId !== '' && consumesSeat
  const [loginId, setLoginId] = useState('')

  // 할당하면 상한을 넘게 되는가 — 받은 좌석 수로 미리 판정한다(13-223). 좌석을 쓰지 않는 할당은 더할 좌석이 0 이다
  const plan = plans.find((p) => p.id === planId)
  const over = plan && plan.used !== undefined && plan.seatTotal !== undefined
    ? seatOverAfter(plan.used, plan.seatTotal, seat ? picked.length : 0)
    : null

  /** 더한다 — 이미 고른 사람은 그대로, 순서는 고른 순서 */
  const add = (more: readonly PickPerson[]) => setPicked((prev) => {
    const have = new Set(prev.map((p) => p.id))
    return [...prev, ...more.filter((p) => !have.has(p.id))]
  })

  /** 직무의 재직자를 칩으로 더한다. 직무 둘을 차례로 고르면 합쳐진다 — 이름은 그때 받는다(전원을 미리 싣지 않는다) */
  async function pickJobRole(role: JobRolePickDto) {
    setError('')
    const rows = await fetchJobRolePeople(role.jobRoleId, softwareId)
    if (!rows) { setError(ko.jobRolePeopleFailed); return }
    add(rows)
    setDone(ko.jobRolePeoplePicked(role.name, rows.length))
  }

  const outside =
    choices.activeWithoutJobRole + choices.onLeave > 0
      ? ko.jobRolePeopleOutside(choices.activeWithoutJobRole, choices.onLeave)
      : ''

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (picked.length === 0) {
      setError(ko.pickPerson)
      return
    }
    // 넘게 되면 보내지 않는다 — 단추가 꺼져 있어도 칸에서 Enter 를 누를 수 있다
    if (over) return
    void send()
  }

  async function send() {
    setBusy(true)
    setError('')
    setDone('')

    // 한 사람씩 보낸다. 한 건이 막혀도 나머지는 붙는다 — 어디까지 됐는지 알려준다.
    const failed: string[] = []
    for (const personId of picked.map((p) => p.id)) {
      const r = await sendAssign({
        softwareId,
        planId: planId || null,
        personId,
        isAdmin,
        consumesSeat: seat,
        // 식별자는 여러 명에게 같은 값을 붙일 수 없다. 한 명일 때만 보낸다.
        loginId: picked.length === 1 ? loginId.trim() || null : null,
      })
      if (!r.ok) {
        failed.push(`${picked.find((p) => p.id === personId)?.name ?? personId}: ${r.message}`)
      }
    }

    setBusy(false)
    if (failed.length > 0) setError(failed.join(' · '))
    const ok = picked.length - failed.length
    if (ok > 0) {
      setDone(ko.assigned(ok))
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
      <select
        id={`${uid}-plan`} value={planId}
        // 플랜을 고르면 좌석 칸을 켠다 — "플랜 없음" 이면 아래 칸이 꺼지고 잠긴다(13-157)
        onChange={(e) => { setPlanId(e.target.value); setConsumesSeat(e.target.value !== '') }}
      >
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
      {planFirst && !soloDefault && <div className="inline-form">{planField}</div>}
      <fieldset>
        <legend>{ko.pickPeople}</legend>
        <PersonPickChips
          source="/api/directory/people?pick=assignable" label={ko.pickPeople}
          value={picked} onChange={(next) => { setPicked(next); setDone('') }}
          tools={({ results }) => {
            const fresh = results?.filter((p) => !picked.some((x) => x.id === p.id)) ?? []
            return (
              <>
              <div className="assign__tools">
                <JobRolePick compact jobRoles={choices.jobRoles} onPick={(r) => void pickJobRole(r)} outside="" />
                <button type="button" className="btn-link assign__tool" disabled={!results || fresh.length === 0} onClick={() => add(fresh)}>
                  {results ? ko.pickResults(fresh.length) : ko.pickAll}
                </button>
                <button type="button" className="btn-link assign__tool" disabled={picked.length === 0} onClick={() => setPicked([])}>
                  {ko.unpickAll}
                </button>
                <span className="assign__count">{ko.pickedPeople(picked.length)}</span>
              </div>
              {/* 직무로 들어오지 않는 사람 수는 한 줄 아래 — 버튼 줄이 접히지 않게 */}
              {outside && <p className="form-help role-pick__outside assign__outside">{outside}</p>}
              </>
            )
          }}
        />
      </fieldset>

      <div className="inline-form">
        {!planFirst && !soloDefault && planField}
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
            type="checkbox" checked={seat} disabled={planId === ''}
            onChange={(e) => setConsumesSeat(e.target.checked)}
          />
          {ko.colSeat}
        </label>
        <button type="submit" className="btn btn--primary" disabled={busy || over !== null}>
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

      {/* 시트 상한 — 넘게 되면 "{플랜} {사용}/{상한}" 붉은 숫자 한 줄, 고칠 수 있는 사람에게만 [시트 추가](13-223) */}
      {over && plan && (
        <SeatCapLines
          lines={[{
            key: plan.id, name: plan.name, used: over.used, total: over.total,
            addHref: choices.canEditPlan ? planEditHref(locale, softwareId, plan.id) : undefined,
          }]}
        />
      )}

      {done && <p className="field-done">{done}</p>}
      {error && <p className="field-error">{error}</p>}
    </form>
  )
}
