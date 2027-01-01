'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import type { AssignableAssetDto, AssignableAssetListDto } from '../dto'
import { ko } from '../locales/ko'
import { sendAction } from './action-send'

/** 검색어를 멈추고 기다리는 시간 — 글자마다 요청하지 않는다 */
const SEARCH_WAIT_MS = 250

/**
 * 임직원 상세 [자산 할당](screens/directory "자산 할당", 03-decisions 13-394 ① · 리뷰 R-339). [라이선스 부여] 와 같은 `<details>` 단추로 접어 두고,
 * **처음 펼칠 때** 후보를 읽는다(임직원 상세의 첫 조회를 늘리지 않는다). 검색은 서버(`GET /api/lifecycle/people/[id]/assignable?q=`)가 한다.
 *
 * - 고른 자산은 검색어를 바꿔도 남고 목록 맨 위에 선다. 고른 수는 단추 "n개 할당" 에만 적는다.
 * - 저장은 자산마다 동작 api 를 한 번씩 부른다(`sendAction`, 03-flows "여러 건을 한 번에") — 한 대가 막혀도 나머지는 할당된다. 막힌 자산은 고른 채로
 *   두고 "자산번호 — 이유"(자산 목록 일괄 처리와 같은 문구)를 보인다.
 * - 할당 뒤 표를 다시 그리고 초점은 검색 칸으로 옮긴다 — 꺼진 단추에 초점을 두지 않는다(문서 처음으로 떨어지지 않게).
 */
export function PersonAssign({ personId }: { personId: string }) {
  const router = useRouter()
  const searchRef = useRef<HTMLInputElement>(null)
  const seq = useRef(0)
  const [opened, setOpened] = useState(false)
  const [query, setQuery] = useState('')
  const [list, setList] = useState<AssignableAssetListDto | null>(null)
  const [picked, setPicked] = useState<Record<string, AssignableAssetDto>>({})
  const [busy, setBusy] = useState(false)
  const [failed, setFailed] = useState<{ id: string; assetNo: string; message: string }[]>([])

  async function load(q: string) {
    const mine = ++seq.current
    const res = await fetch(`/api/lifecycle/people/${personId}/assignable?q=${encodeURIComponent(q)}`)
    if (mine !== seq.current) return
    setList(res.ok ? ((await res.json()) as AssignableAssetListDto) : { rows: [], total: 0 })
  }

  // 펼친 뒤 검색어가 바뀌면 잠시 기다렸다 다시 읽는다 — 처음 펼칠 때는 바로 읽는다(onToggle)
  useEffect(() => {
    if (!opened) return
    const t = setTimeout(() => { void load(query.trim()) }, SEARCH_WAIT_MS)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- load 는 personId 만 읽는다
  }, [query])

  function onToggle(e: React.SyntheticEvent<HTMLDetailsElement>) {
    if (!e.currentTarget.open || opened) return
    setOpened(true)
    // toggle 이벤트는 비동기로 오므로 그 사이 검색 칸에 친 글자가 있을 수 있다 — 빈 값이 아니라 지금 검색어로 읽는다
    void load(query.trim())
  }

  function toggle(a: AssignableAssetDto) {
    setPicked((prev) => {
      const next = { ...prev }
      if (a.id in next) delete next[a.id]
      else next[a.id] = a
      return next
    })
  }

  const pickedRows = Object.values(picked).sort((a, b) => a.assetNo.localeCompare(b.assetNo))
  const rest = (list?.rows ?? []).filter((r) => !(r.id in picked))
  const more = list ? Math.max(0, list.total - list.rows.length) : 0

  async function submit(e: React.FormEvent) {
    e.preventDefault()
    if (pickedRows.length === 0 || busy) return
    setBusy(true)
    setFailed([])
    const out: { id: string; assetNo: string; message: string }[] = []
    for (const a of pickedRows) {
      const r = await sendAction(a.id, { action: 'ASSIGN', holderId: personId })
      if (!r.ok) out.push({ id: a.id, assetNo: a.assetNo, message: r.message })
    }
    setBusy(false)
    setFailed(out)
    setPicked(Object.fromEntries(pickedRows.filter((a) => out.some((o) => o.id === a.id)).map((a) => [a.id, a])))
    if (out.length < pickedRows.length) {
      router.refresh()
      void load(query.trim())
    }
    searchRef.current?.focus()
  }

  const row = (a: AssignableAssetDto) => (
    <div key={a.id} className="person-assign__row">
      <label className="inline-check">
        <input type="checkbox" checked={a.id in picked} onChange={() => toggle(a)} />
        <span className="person-assign__no">{a.assetNo}</span>
        <span className="person-assign__name" title={a.name}>{a.name}</span>
      </label>
      {a.className && <span className="person-assign__class">{a.className}</span>}
    </div>
  )

  return (
    <details className="person-grant" onToggle={onToggle}>
      <summary className="btn">{ko.assignTitle}</summary>
      <form className="person-grant__body person-assign" aria-label={ko.assignTitle} onSubmit={submit}>
        <fieldset>
          <legend>{ko.assignLegend}</legend>
          <input
            ref={searchRef} type="search" className="person-assign__search"
            aria-label={ko.assignSearch} placeholder={ko.assignSearch}
            value={query} onChange={(e) => setQuery(e.target.value)} maxLength={60}
          />
          {list && (
            <div className="assign__software person-assign__list">
              {pickedRows.length === 0 && rest.length === 0 ? (
                <p className="empty">{query.trim() ? ko.assignNoHit : ko.assignNoStock}</p>
              ) : (
                <>
                  {pickedRows.map(row)}
                  {rest.map(row)}
                  {more > 0 && <p className="person-assign__more">{ko.assignMore(more)}</p>}
                </>
              )}
            </div>
          )}
        </fieldset>
        <div className="assign__submit">
          <button type="submit" className="btn btn--primary" disabled={busy || pickedRows.length === 0}>
            {ko.assignSubmit(pickedRows.length)}
          </button>
        </div>
        {failed.length > 0 && (
          <ul className="person-assign__failed" role="alert">
            {failed.map((f) => <li key={f.id}>{ko.bulkFailedOne(f.assetNo, f.message)}</li>)}
          </ul>
        )}
      </form>
    </details>
  )
}
