'use client'

import { useState } from 'react'
import { useRouter } from 'next/navigation'
import { ko } from '../locales/ko'
import { sendAssign } from './assign-send'

type SoftwareOpt = { id: string; name: string; plans: { id: string; name: string }[] }

/**
 * 한 사람에게 소프트웨어 여러 개를 한 번에 할당한다(04-usage-feedback 16). 계정 관리를 **사람으로 좁혔을 때**
 * 나온다 — 사람 상세 화면은 만들지 않는다.
 *
 * 소프트웨어마다 플랜을 고르고, 관리자 여부와 좌석 소비는 한 번에 정한다. 이미 계정이 있는 소프트웨어는
 * "계정 있음" 으로 적되 막지 않는다 — 다른 플랜은 허용된다. 같은 플랜이면 service 가 막고 그 소프트웨어만
 * 실패로 알린다(03-flows 10 "여러 건을 한 번에").
 *
 * 한 건씩 보낸다 — 할당 묶음(`AssignBlock`)과 같은 요청(`sendAssign`)을 쓴다.
 */
export function AssignToPersonBlock({
  person, software, hasAccountIn,
}: {
  person: { id: string; name: string }
  software: SoftwareOpt[]
  /** 이 사람이 해제되지 않은 계정을 든 소프트웨어. */
  hasAccountIn: string[]
}) {
  const router = useRouter()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [done, setDone] = useState('')

  /** 고른 소프트웨어 → 고른 플랜(빈 값은 플랜 없음). 키가 있으면 고른 것이다. */
  const [picked, setPicked] = useState<Record<string, string>>({})
  const [isAdmin, setIsAdmin] = useState(false)
  const [consumesSeat, setConsumesSeat] = useState(true)
  const [query, setQuery] = useState('')

  const q = query.trim().toLowerCase()
  const shown = q ? software.filter((s) => s.name.toLowerCase().includes(q)) : software
  const pickedIds = Object.keys(picked)
  // 처음 고를 때의 플랜은 첫 플랜이다. 좌석 소비가 기본으로 켜져 있어 플랜 없음이면 막힌다.
  const firstPlan = (s: SoftwareOpt) => s.plans[0]?.id ?? ''

  function toggle(s: SoftwareOpt) {
    setPicked((prev) => {
      const next = { ...prev }
      if (s.id in next) delete next[s.id]
      else next[s.id] = firstPlan(s)
      return next
    })
  }

  /** 보이는 소프트웨어만 더한다. 이미 고른 것(검색 밖 포함)과 그 플랜은 그대로 둔다. */
  function pickShown() {
    setPicked((prev) => {
      const next = { ...prev }
      for (const s of shown) if (!(s.id in next)) next[s.id] = firstPlan(s)
      return next
    })
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pickedIds.length === 0) {
      setError(ko.pickOneSoftware)
      return
    }
    setBusy(true)
    setError('')
    setDone('')

    const failed: string[] = []
    const overAt: string[] = []
    for (const s of software.filter((x) => x.id in picked)) {
      const planId = picked[s.id] || null
      const r = await sendAssign({
        softwareId: s.id, planId, personId: person.id, isAdmin, consumesSeat, loginId: null,
      })
      const label = [s.name, s.plans.find((p) => p.id === planId)?.name].filter(Boolean).join(' · ')
      if (!r.ok) {
        failed.push(`${label}: ${r.message}`)
        continue
      }
      if (r.over > 0) overAt.push(label)
    }

    setBusy(false)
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
            shown.map((s) => (
              <li key={s.id}>
                <label className="inline-check">
                  <input type="checkbox" checked={s.id in picked} onChange={() => toggle(s)} />
                  {s.name}
                </label>
                {hasAccountIn.includes(s.id) && <span className="tag tag--quiet">{ko.hasAccount}</span>}
                <select
                  aria-label={`${s.name} ${ko.colPlan}`}
                  value={picked[s.id] ?? firstPlan(s)}
                  disabled={!(s.id in picked)}
                  onChange={(e) => setPicked((prev) => ({ ...prev, [s.id]: e.target.value }))}
                >
                  <option value="">{ko.noPlanOption}</option>
                  {s.plans.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
              </li>
            ))
          )}
        </ul>
      </fieldset>

      <div className="inline-form">
        <label className="inline-check">
          <input type="checkbox" checked={isAdmin} onChange={(e) => setIsAdmin(e.target.checked)} />
          {ko.colAdmin}
        </label>
        <label className="inline-check">
          <input type="checkbox" checked={consumesSeat} onChange={(e) => setConsumesSeat(e.target.checked)} />
          {ko.colSeat}
        </label>
        <button type="submit" className="btn btn--primary" disabled={busy}>
          {ko.assign}
        </button>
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
      </div>

      <p className="form-help">{ko.assignManyHelp}</p>
      {done && <p className="field-done">{done}</p>}
      {error && <p className="field-error">{error}</p>}
    </form>
  )
}
