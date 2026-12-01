'use client'

import { useEffect, useRef, useState } from 'react'
import { useParams, useRouter } from 'next/navigation'
import { seatOverAfter } from '@/core/domain/seat'
import { planEditHref } from '@/core/ui/links'
import { ko } from '../locales/ko'
import { sendAssign } from './assign-send'
import { SeatOverBox, seatOverCost, useSeatAsk, type PlanPriceOpt, type SeatOverLine } from './seat-over-box'

/**
 * `free` — 빈 좌석(좌석이 보이고 상한이 있을 때만, 단계 U-8). `used` · `seatTotal` — 좌석이 보일 때만 오는 수이고,
 * 고른 플랜이 상한을 넘게 되는지를 이것으로 미리 판정한다(03-decisions 13-65 · 13-91)
 */
type SoftwareOpt = {
  id: string
  name: string
  plans: ({ id: string; name: string; free?: number | null; used?: number; seatTotal?: number | null; isDefault?: boolean } & PlanPriceOpt)[]
}

/** 기본 플랜 하나뿐인 소프트웨어인가 — 플랜 이름 · 고르기를 보이지 않는다(03-decisions 13-127) */
const soloDefault = (s: SoftwareOpt) => s.plans.length === 1 && !!s.plans[0]!.isDefault

/** 선택만일 때 줄 끝 — "{플랜} 외 n · 빈 좌석 n". 플랜이 없으면 "플랜 없음", 기본 플랜 하나뿐이면 "빈 좌석 n" 만(13-127) */
function planLabel(s: SoftwareOpt, planId: string): string {
  const plan = s.plans.find((p) => p.id === planId)
  if (!plan) return ko.noPlanOption
  if (soloDefault(s)) return plan.free == null ? '' : ko.grantFree(plan.free)
  const name = s.plans.length > 1 ? ko.planMore(plan.name, s.plans.length - 1) : plan.name
  return plan.free == null ? name : `${name} · ${ko.grantFree(plan.free)}`
}

/**
 * 한 사람에게 소프트웨어 여러 개를 한 번에 할당한다(04-usage-feedback 16). 계정 관리를 **사람으로 좁혔을 때**와
 * **임직원 상세**(단계 U-8 — 그 직무의 기본 라이선스가 "기본" 표시와 함께 미리 골라져 있다, `defaults`)에 나온다.
 *
 * **임직원 상세(`embedded`)는 선택만으로 부여한다**(03-decisions ⑩ S-8, U-12f) — 플랜은 직무 기본 플랜, 없으면 유일한 플랜,
 * 여럿이면 첫 플랜(02-data-model `job_default_plan` 의 "비면 첫 플랜" 과 같은 규칙)이 붙고, 관리자 아님 · 플랜이 있으면 좌석 씀이다.
 * 줄마다 붙을 플랜과 빈 좌석을 보이고, 이미 가진 소프트웨어는 고를 수 없다(같은 플랜이 되어 service 가 막는다).
 * 계정 관리의 묶음은 지금처럼 플랜 · 관리자 · 좌석을 고른다.
 *
 * 소프트웨어마다 플랜을 고르고, 관리자 여부와 좌석 소비는 한 번에 정한다. 이미 계정이 있는 소프트웨어는
 * "계정 있음" 으로 적되 막지 않는다 — 다른 플랜은 허용된다. 같은 플랜이면 service 가 막고 그 소프트웨어만
 * 실패로 알린다(03-flows 10 "여러 건을 한 번에").
 *
 * 한 건씩 보낸다 — 할당 묶음(`AssignBlock`)과 같은 요청(`sendAssign`)을 쓴다.
 *
 * **좌석을 넘기게 되면 보내기 전에 묻는다**(좌석 초과 경고 상자 `SeatOverBox`, 03-decisions 13-65 · 13-89) — 넘는 소프트웨어마다
 * 한 줄이고, 플랜을 고칠 수 있는 사람(`canEditPlan`)에게는 줄마다 "좌석 상한 고치기" 가 붙는다. 막지 않는다.
 */
export function AssignToPersonBlock({
  person, software, hasAccountIn, defaults, embedded = false, canEditPlan = false,
}: {
  person: { id: string; name: string }
  software: SoftwareOpt[]
  /** 이 사람이 해제되지 않은 계정을 든 소프트웨어. */
  hasAccountIn: string[]
  /** 미리 고를 것 — 소프트웨어 id → 플랜 id(없으면 ''). 직무 기본 라이선스다(단계 U-8) */
  defaults?: Record<string, string>
  /** 임직원 상세에 늘 펼쳐 둔다 — 여닫는 단추가 없다 */
  embedded?: boolean
  /** 좌석 초과 경고 상자의 "좌석 상한 고치기" 를 보일지 — `software` 수정 권한(03-decisions 13-89) */
  canEditPlan?: boolean
}) {
  const router = useRouter()
  const locale = (useParams().locale as string) ?? 'ko'
  /** 선택만으로 부여(S-8) — 임직원 상세 */
  const pickOnly = embedded
  const [open, setOpen] = useState(embedded)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  /** 고른 소프트웨어 → 고른 플랜(빈 값은 플랜 없음). 키가 있으면 고른 것이다. */
  const [picked, setPicked] = useState<Record<string, string>>(
    Object.fromEntries(Object.entries(defaults ?? {}).filter(([id]) => !hasAccountIn.includes(id))),
  )
  const [isAdmin, setIsAdmin] = useState(false)
  const [consumesSeat, setConsumesSeat] = useState(true)
  const [query, setQuery] = useState('')

  const q = query.trim().toLowerCase()
  const shown = q ? software.filter((s) => s.name.toLowerCase().includes(q)) : software
  const pickedIds = Object.keys(picked)
  // 처음 고를 때의 플랜은 첫 플랜이다. 좌석 소비가 기본으로 켜져 있어 플랜 없음이면 막힌다.
  const firstPlan = (s: SoftwareOpt) => s.plans[0]?.id ?? ''
  /** 선택만일 때 붙을 플랜 — 직무 기본(이미 비면 첫 플랜으로 풀려 옴) → 첫 플랜(하나뿐이면 그 플랜) */
  const planFor = (s: SoftwareOpt) => (pickOnly && defaults && s.id in defaults ? defaults[s.id] : firstPlan(s))
  const held = (s: SoftwareOpt) => pickOnly && hasAccountIn.includes(s.id)

  function toggle(s: SoftwareOpt) {
    if (held(s)) return
    setPicked((prev) => {
      const next = { ...prev }
      if (s.id in next) delete next[s.id]
      else next[s.id] = planFor(s)
      return next
    })
  }

  /** 보이는 소프트웨어만 더한다. 이미 고른 것(검색 밖 포함)과 그 플랜은 그대로 둔다. */
  function pickShown() {
    setPicked((prev) => {
      const next = { ...prev }
      for (const s of shown) if (!(s.id in next) && !held(s)) next[s.id] = planFor(s)
      return next
    })
  }

  /** 그 소프트웨어에 붙일 계정이 좌석을 쓰는가 — 선택만이면 플랜이 있을 때만 쓴다(플랜 없이 좌석을 쓰면 service 가 막는다) */
  const usesSeat = (planId: string | null) => (pickOnly ? planId !== null : consumesSeat)

  // 고른 것 가운데 할당하면 상한을 넘게 되는 플랜 — 한 사람이므로 플랜마다 한 석씩 더한다. 좌석 수가 숨김이면 미리 알 수 없다(13-91)
  const overLines: SeatOverLine[] = software.flatMap((s) => {
    if (!(s.id in picked)) return []
    const plan = s.plans.find((p) => p.id === picked[s.id])
    if (!plan || plan.used === undefined || plan.seatTotal === undefined) return []
    const over = seatOverAfter(plan.used, plan.seatTotal, usesSeat(plan.id) ? 1 : 0)
    return over
      ? [{
        key: s.id, name: `${s.name} · ${plan.name}`, ...over, fixHref: canEditPlan ? planEditHref(locale, s.id, plan.id) : undefined,
        // 단가 플랜이면 "그래도 할당하면 비용도 n석(월 x)으로 셉니다"(13-88)
        cost: seatOverCost({ ...plan, used: plan.used, seatTotal: plan.seatTotal }, usesSeat(plan.id) ? 1 : 0),
      }]
      : []
  })
  // 경고 상자는 누른 그 고름에만 묶는다 — 소프트웨어 · 플랜 · 좌석 칸을 바꾸면 닫힌다
  const [asked, setAsked] = useSeatAsk(`${consumesSeat}|${Object.entries(picked).map(([k, v]) => `${k}:${v}`).join(',')}`)
  const asking = overLines.length > 0 && asked
  // 취소로 상자를 닫으면 초점을 부여 · 할당 단추로 돌려준다
  const submitBtn = useRef<HTMLButtonElement>(null)
  const backToSubmit = useRef(false)
  useEffect(() => {
    if (!asking && backToSubmit.current) {
      backToSubmit.current = false
      submitBtn.current?.focus()
    }
  }, [asking])

  function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pickedIds.length === 0) {
      setError(ko.pickOneSoftware)
      return
    }
    // 넘게 되면 보내지 않고 묻는다 — "그래도 할당" 만 보낸다
    if (overLines.length > 0) {
      setError('')
      setDone('')
      setAsked(true)
      return
    }
    void send()
  }

  async function send() {
    setBusy(true)
    setError('')
    setDone('')

    const failed: string[] = []
    const overAt: string[] = []
    for (const s of software.filter((x) => x.id in picked)) {
      const planId = picked[s.id] || null
      // 선택만이면 관리자 아님, 좌석은 플랜이 있을 때만 쓴다
      const r = await sendAssign({
        softwareId: s.id, planId, personId: person.id,
        isAdmin: pickOnly ? false : isAdmin, consumesSeat: usesSeat(planId), loginId: null,
      })
      const label = [s.name, s.plans.find((p) => p.id === planId)?.name].filter(Boolean).join(' · ')
      if (!r.ok) {
        failed.push(`${label}: ${r.message}`)
        continue
      }
      if (r.over > 0) overAt.push(label)
    }

    setBusy(false)
    setAsked(false)
    if (failed.length > 0) setError(failed.join(' · '))
    const ok = pickedIds.length - failed.length
    if (ok > 0) {
      setDone(overAt.length > 0 ? ko.assignedSoftwareOver(ok, overAt.join(', ')) : ko.assignedSoftware(ok))
      setPicked({})
      router.refresh()
    }
  }

  if (!open) {
    return (
      <button type="button" className="btn" onClick={() => setOpen(true)}>
        {ko.assignManySoftware}
      </button>
    )
  }

  return (
    <form className="assign assign--software" onSubmit={submit}>
      <fieldset>
        <legend>{ko.pickSoftwareFor(person.name)}</legend>
        {software.length > 0 && (
          <div className="assign__tools">
            <input
              type="search" aria-label={ko.searchSoftware} placeholder={ko.searchSoftware}
              value={query} onChange={(e) => setQuery(e.target.value)} maxLength={60}
            />
            <button type="button" className="btn" disabled={shown.length === 0} onClick={pickShown}>
              {ko.pickAllSoftware}
            </button>
            <button type="button" className="btn" disabled={pickedIds.length === 0} onClick={() => setPicked({})}>
              {ko.unpickAll}
            </button>
            <span className="assign__count">{ko.picked(pickedIds.length)}</span>
          </div>
        )}
        <ul className="assign__software">
          {software.length === 0 ? (
            <li className="empty">{ko.swEmpty}</li>
          ) : shown.length === 0 ? (
            <li className="empty">{ko.noSoftwareHit}</li>
          ) : (
            shown.map((s) => pickOnly ? (
              <li key={s.id} className={held(s) ? 'is-held' : undefined}>
                <label className="inline-check">
                  <input type="checkbox" checked={s.id in picked} disabled={held(s)} onChange={() => toggle(s)} />
                  {s.name}{held(s) && <span className="assign__held"> — {ko.alreadyHeld}</span>}
                </label>
                {defaults && s.id in defaults && !held(s) && <span className="tag tag--pending">{ko.grantDefaultTag}</span>}
                {!held(s) && planLabel(s, planFor(s)) && <span className="assign__plan">{planLabel(s, planFor(s))}</span>}
              </li>
            ) : (
              <li key={s.id}>
                <label className="inline-check">
                  <input type="checkbox" checked={s.id in picked} onChange={() => toggle(s)} />
                  {s.name}
                </label>
                {defaults && s.id in defaults && <span className="tag tag--pending">{ko.grantDefaultTag}</span>}
                {hasAccountIn.includes(s.id) && <span className="tag tag--quiet">{ko.hasAccount}</span>}
                {/* 기본 플랜 하나뿐이면 고르기를 그리지 않고 기본 플랜으로 넣는다(13-127) */}
                {!soloDefault(s) && (
                  <select
                    aria-label={`${s.name} ${ko.colPlan}`}
                    value={picked[s.id] ?? firstPlan(s)}
                    disabled={!(s.id in picked)}
                    onChange={(e) => setPicked((prev) => ({ ...prev, [s.id]: e.target.value }))}
                  >
                    <option value="">{ko.noPlanOption}</option>
                    {s.plans.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.free == null ? p.name : `${p.name} · ${ko.grantFree(p.free)}`}
                      </option>
                    ))}
                  </select>
                )}
              </li>
            ))
          )}
        </ul>
      </fieldset>

      <div className={pickOnly ? 'assign__submit' : 'inline-form'}>
        {!pickOnly && (
          <>
            <label className="inline-check">
              <input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />
              {ko.colAdmin}
            </label>
            <label className="inline-check">
              <input type="checkbox" checked={consumesSeat} onChange={(e) => setConsumesSeat(e.target.checked)} />
              {ko.colSeat}
            </label>
          </>
        )}
        {!asking && (
          <button type="submit" className="btn btn--primary" ref={submitBtn} disabled={busy || (pickOnly && pickedIds.length === 0)}>
            {embedded ? ko.grantSubmit(pickedIds.length) : ko.assign}
          </button>
        )}
        {!embedded && !asking && (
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

      {/* 좌석 초과 경고 상자 — 넘는 소프트웨어마다 한 줄, "그래도 할당" 을 눌러야 보낸다(13-65 · 13-89) */}
      {asking && (
        <SeatOverBox
          lines={overLines}
          busy={busy}
          onCancel={() => { backToSubmit.current = true; setAsked(false) }}
          onGo={() => void send()}
        />
      )}

      <p className="form-help">{pickOnly ? ko.grantPickOnlyHelp : ko.assignManyHelp}</p>
      {done && <p className="field-done">{done}</p>}
      {error && <p className="field-error">{error}</p>}
    </form>
  )
}
