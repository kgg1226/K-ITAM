'use client'

import { useEffect, useId, useRef, useState } from 'react'
import { common } from '@/core/locales/ko'
import { useKeepInView } from './keep-in-view'
import { isSendEnter } from './enter-key'

/** 후보 한 줄 — 서버(`/api/directory/people?pick=`)가 보내는 모양 그대로 */
export type PickPerson = {
  id: string; name: string; orgName: string | null; status: 'ACTIVE' | 'ON_LEAVE' | 'LEFT'; noPledge?: boolean
  /** 사람이 아닌 후보(예: 훈련 신고의 자산, 리뷰 R-289)의 식별자 — 이름 앞에 고정폭으로. `orgName` 자리가 둘째 줄(대분류 · 사용자) */
  code?: string
  /** 후보에 보이되 선택할 수 없는 줄(로그인 계정 발급 칸의 "계정 있음", 13-367 ①) — 이름 뒤 회색 태그는 칸의 `blockedTag` */
  blocked?: boolean
}
/** 사람이 아닌 고정 값(예: 자산 목록 사용자 필터의 "공용") — 후보 맨 위에 늘 있다 */
export type PickExtra = { value: string; label: string }

const t = common.personPick
/** 입력이 멈추고 찾기까지 기다리는 시간 — 전체 검색과 같다 */
const WAIT_MS = 250

/**
 * 후보를 서버에서 읽는다(03-decisions 13-362 ⑤). 검색어가 없으면 대상이 20명 이하일 때만 전원이 온다 — 넘으면 빈 목록이라 검색 입력만 보인다.
 * `source` 는 범위가 붙은 주소(예 `/api/directory/people?pick=assignable`) — 조각은 어느 모듈의 사람인지 모른다(절대 규칙 4).
 */
function useCandidates(source: string, q: string, open: boolean) {
  const [got, setGot] = useState<{ q: string; rows: PickPerson[] } | null>(null)
  useEffect(() => {
    if (!open) return
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`${source}&q=${encodeURIComponent(q.trim())}`, { signal: ctrl.signal })
        if (!res.ok) return
        const body = (await res.json()) as { rows: PickPerson[] }
        setGot({ q: q.trim(), rows: body.rows })
      } catch {
        // 중간에 바뀐 검색어 — 앞 요청은 버린다
      }
    }, q.trim() ? WAIT_MS : 0)
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [source, q, open])
  // 앞 검색어의 결과 — 새 결과가 오기 전에는 그대로 보이되, "결과 없음" 은 지금 검색어의 결과일 때만(`fresh`)
  return { rows: got?.rows ?? null, fresh: got !== null && got.q === q.trim() }
}

/** 후보 줄의 이름 · 조직(12px --tx3) · 휴직 · 퇴사 회색 태그(13-362 ④) */
function Candidate({ p, blockedTag }: { p: PickPerson; blockedTag?: string }) {
  return (
    <>
      <span className="pick__name">
        {p.code && <span className="mono">{p.code}</span>}{p.name}{p.status !== 'ACTIVE' && <span className="tag">{common.personStatus[p.status]}</span>}
        {p.blocked && blockedTag && <span className="tag">{blockedTag}</span>}
      </span>
      {p.orgName && <span className="pick__sub">{p.orgName}</span>}
    </>
  )
}

/** ↑↓ — 후보를 순환한다. 초점은 검색 입력에 남으므로, 목록의 보이는 범위를 벗어난 후보는 직접 스크롤해 보인다(리뷰 R-370).
 *  마우스는 움직였을 때만(`onMouseMove`) 따라간다 — `onMouseEnter` 는 스크롤로 포인터 밑에 온 줄에도 발생해 방금 이동한 후보를 덮어쓴다 */
function arrowTo(e: React.KeyboardEvent, listId: string, active: number, count: number, move: (i: number) => void) {
  if (count === 0) return
  e.preventDefault()
  const next = e.key === 'ArrowDown' ? (active + 1) % count : active <= 0 ? count - 1 : active - 1
  move(next)
  document.getElementById(`${listId}-${next}`)?.scrollIntoView({ block: 'nearest' })
}

/** 펼친 칸 — 맨 위 검색 입력, 아래 후보(13-362 ①). ↑↓ · Enter · Esc, ARIA combobox(⑥) */
function PickPanel({ source, extras = [], skip, onPick, onClose, label, blockedTag, searchLabel = t.search }: {
  source: string
  /** 검색 입력의 보조 기술용 이름 — 이메일로도 찾는 칸은 그렇게 알린다(13-367 ①) */
  searchLabel?: string
  /** `blocked` 줄의 회색 태그 글 */
  blockedTag?: string
  extras?: PickExtra[]
  /** 후보에서 뺄 id(이미 고른 사람 · 고를 수 없는 사람) */
  skip: ReadonlySet<string>
  onPick: (v: { value: string; person?: PickPerson; label: string }) => void
  onClose: () => void
  label: string
}) {
  const [q, setQ] = useState('')
  const { rows, fresh } = useCandidates(source, q, true)
  const [active, setActive] = useState(-1)
  const listId = useId()
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus() }, [])
  const items = [
    ...extras.filter((e) => !skip.has(e.value) && (!q.trim() || e.label.includes(q.trim()))).map((e) => ({ value: e.value, label: e.label, person: undefined })),
    ...(rows ?? []).filter((p) => !skip.has(p.id)).map((p) => ({ value: p.id, label: p.name, person: p })),
  ]
  const choose = (it: (typeof items)[number] | undefined) => {
    if (!it || it.person?.blocked) return
    onPick(it); setQ(''); setActive(-1)
  }
  const typed = q.trim() !== ''
  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') { e.preventDefault(); onClose(); return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') arrowTo(e, listId, active, items.length, setActive)
    if (isSendEnter(e)) {
      e.preventDefault()
      choose(items[active] ?? (typed ? items.find((x) => !x.person?.blocked) : undefined))
    }
  }
  return (
    <div className="pick__panel">
      <input
        ref={input} type="search" className="pick__search" value={q} aria-label={`${label} — ${searchLabel}`}
        role="combobox" aria-expanded={items.length > 0} aria-controls={listId} aria-autocomplete="list" autoComplete="off"
        aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
        onChange={(e) => { setQ(e.target.value); setActive(-1) }} onKeyDown={onKeyDown}
      />
      <ul id={listId} role="listbox" aria-label={t.results} className="pick__list">
        {items.map((it, i) => (
          <li
            key={it.value} id={`${listId}-${i}`} data-id={it.value} role="option" aria-selected={i === active}
            aria-disabled={it.person?.blocked ? true : undefined}
            className={`pick__opt${i === active ? ' on' : ''}${it.person?.blocked ? ' pick__opt--off' : ''}`}
            onMouseMove={() => setActive(i)}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => choose(it)}
          >
            {it.person ? <Candidate p={it.person} blockedTag={blockedTag} /> : <span className="pick__name">{it.label}</span>}
          </li>
        ))}
      </ul>
      {/* 알림 자리는 늘 두고 글만 바꾼다 — 나중에 끼운 role=status 는 화면 읽기 도구가 읽지 않을 수 있다(Modern Web Guidance accessibility 8) */}
      <p className={typed && fresh && items.length === 0 ? 'pick__empty' : 'sr-only'} role="status">
        {typed && fresh && items.length === 0 ? t.empty : ''}
      </p>
    </div>
  )
}

/** 바깥을 누르거나 Esc 면 닫는다 */
function useOutside(root: React.RefObject<HTMLElement | null>, open: boolean, close: () => void) {
  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) close() }
    document.addEventListener('mousedown', onDown)
    return () => document.removeEventListener('mousedown', onDown)
  }, [root, open, close])
}

/**
 * **여러 사람 선택 칸**(03-decisions 13-362 · 리뷰 R-280) — 목록 화면 필터 줄의 사람 칸. 체크 목록(`CheckMenu`)과 같은 자리 · 같은 단추이고,
 * 펼치면 맨 위에 고른 사람 칩, 그 아래 검색 입력 · 후보(최대 20명). 칩의 × 로 뺀다. 체크 목록처럼 **닫을 때 한 번 보낸다**(바뀐 것이 없으면
 * 보내지 않는다) — 고른 값은 숨은 칸 `name=a&name=b` 로 간다. 임직원 전원을 화면에 싣지 않는다(13-329).
 */
export function PersonPickMenu({ name, label, source, selected, allLabel, extras = [] }: {
  name: string
  label: string
  source: string
  /** 고른 값 — 사람이면 이름 · 조직을 서버가 미리 읽어 준다(`listPeopleByIds`) */
  selected: { value: string; label: string }[]
  allLabel: string
  extras?: PickExtra[]
}) {
  const [picked, setPicked] = useState(selected)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const labelId = useId()
  const initial = useRef(selected.map((s) => s.value).sort().join('\u0000'))
  const pending = useRef(false)

  const summary = picked.length === 0 ? allLabel
    : picked.length <= 2 ? picked.map((p) => p.label).join(' · ')
      : common.filterOp.menuMore(picked[0]!.label, picked.length - 1)

  // 닫을 때 한 번 보낸다 — 숨은 칸이 다시 그려진 뒤에 보내야 해서 다음 그리기에서 보낸다
  useEffect(() => {
    if (open || !pending.current) return
    pending.current = false
    const now = picked.map((p) => p.value).sort().join('\u0000')
    if (now !== initial.current) root.current?.closest('form')?.requestSubmit()
  }, [open, picked])
  const close = () => { if (open) { pending.current = true; setOpen(false) } }
  useOutside(root, open, close)
  const panel = useKeepInView<HTMLDivElement>(open)

  return (
    <div className="check-menu pick" role="group" aria-labelledby={labelId} data-defer-submit ref={root}>
      <span id={labelId} className="check-menu__label">{label}</span>
      <div className="check-menu__box">
        <button
          type="button" className="check-menu__btn" aria-expanded={open} aria-label={`${label}: ${summary}`} title={summary}
          onClick={() => (open ? close() : setOpen(true))}
        >
          <span className="check-menu__text">{summary}</span>
        </button>
        {open && (
          <div ref={panel} className="check-menu__panel">
            <p className="check-menu__note">{common.filterOp.menuNote}</p>
            {picked.length > 0 && (
              <ul className="pick__chips">
                {picked.map((p) => (
                  <li key={p.value} className="pick__chip">
                    <span>{p.label}</span>
                    <button type="button" aria-label={t.remove(p.label)} onClick={() => setPicked((all) => all.filter((x) => x.value !== p.value))}>×</button>
                  </li>
                ))}
              </ul>
            )}
            <PickPanel
              source={source} extras={extras} label={label} skip={new Set(picked.map((p) => p.value))}
              onPick={(v) => setPicked((all) => [...all, { value: v.value, label: v.label }])} onClose={close}
            />
          </div>
        )}
      </div>
      {picked.map((p) => <input key={p.value} type="hidden" name={name} value={p.value} />)}
    </div>
  )
}

/**
 * **한 사람 선택 칸**(13-362 ②) — 검토자 · 배정 대상처럼 한 사람만 고르는 칸. 칩을 쓰지 않고 고른 이름이 칸 자리에 남으며 끝의 작은 × 로 지운다.
 * 다시 누르면 검색 목록이 열린다. 폼에는 숨은 칸 `name` 으로, 부르는 쪽 상태에는 `onChange` 로 알린다.
 */
export function PersonPick({ id, name, source, value, onChange, skip = [], required, label, disabled, extras = [], emptyLabel, submitOnChange, describedBy, blockedTag, searchLabel }: {
  id?: string
  name?: string
  source: string
  /** 처음 고른 사람. 바깥에서 비우려면 `key` 를 바꿔 새로 그린다 */
  value: PickPerson | null
  onChange?: (p: PickPerson | null) => void
  /** 고를 수 없는 사람(예: 기록하는 본인) */
  skip?: readonly string[]
  required?: boolean
  /** 보조 기술용 칸 이름(보이는 label 은 부르는 쪽이 `htmlFor={id}` 로 둔다) */
  label: string
  disabled?: boolean
  /** 사람이 아닌 값(예: 공용) — 후보 맨 위. 고르면 `id` 가 그 값인 줄로 알린다 */
  extras?: PickExtra[]
  /** 아무도 고르지 않았을 때 칸에 보일 글(예: 기본값 설명). 없으면 빈 칸 */
  emptyLabel?: string
  /** 목록 필터 줄의 한 사람 칸 — 고르거나 지우면 숨은 칸이 다시 그려진 뒤 폼을 한 번 보낸다 */
  submitOnChange?: boolean
  /** 칸 아래 도움 줄의 id(`aria-describedby`) */
  describedBy?: string
  /** 선택할 수 없는 후보(`blocked`) 이름 뒤 회색 태그 글(예 "계정 있음", 13-367 ①) */
  blockedTag?: string
  /** 검색 입력의 보조 기술용 이름(기본 "이름 · 조직 검색") */
  searchLabel?: string
}) {
  const [now, setNow] = useState<PickPerson | null>(value)
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const pending = useRef(false)
  const set = (p: PickPerson | null) => { setNow(p); onChange?.(p); if (submitOnChange) pending.current = true }
  useEffect(() => {
    if (!pending.current) return
    pending.current = false
    root.current?.closest('form')?.requestSubmit()
  }, [now])
  const close = () => setOpen(false)
  useOutside(root, open, close)
  const pop = useKeepInView<HTMLDivElement>(open)
  return (
    <div className="pick pick--one" ref={root} data-leave-value={now?.id ?? ''} data-defer-submit={submitOnChange ? '' : undefined}>
      <div className="pick__field">
        <button
          id={id} type="button" className="pick__value" aria-expanded={open} aria-label={`${label}: ${now?.name ?? emptyLabel ?? ''}`} aria-describedby={describedBy} disabled={disabled}
          onClick={() => setOpen((o) => !o)}
        >
          {now ? <span className="pick__name">{now.code && <span className="mono">{now.code}</span>}{now.name}{now.status !== 'ACTIVE' && <span className="tag">{common.personStatus[now.status]}</span>}</span>
            : emptyLabel ? <span className="pick__placeholder">{emptyLabel}</span> : null}
        </button>
        {now && !disabled && <button type="button" className="pick__clear" aria-label={t.clear(now.name)} onClick={() => set(null)}>×</button>}
      </div>
      {open && (
        <div ref={pop} className="pick__pop">
          <PickPanel
            source={source} label={label} skip={new Set(skip)} extras={extras} blockedTag={blockedTag} searchLabel={searchLabel}
            onPick={(v) => { set(v.person ?? { id: v.value, name: v.label, orgName: null, status: 'ACTIVE' }); setOpen(false) }} onClose={close}
          />
        </div>
      )}
      {name && <input type="hidden" name={name} value={now?.id ?? ''} required={required} />}
    </div>
  )
}

/** 칩을 이만큼까지 보이고 나머지는 "외 n명" 으로 접는다(13-365 ②) */
const CHIP_FOLD = 10

/**
 * **여러 사람 칸 — 폼 안**(03-decisions 13-365) — 공용 계정 접근 가능자처럼 폼에서 여러 사람을 선택하는 칸.
 * ① 입력 칸을 누르면 후보가 펼쳐지고, 선택해도 닫지 않고 이어서 고른다. Esc · 칸 밖을 누르면 닫힌다. 값은 부르는 쪽 상태(`onChange`)로만
 *   알리고 저장할 때 반영된다. ② 칩은 입력 칸 위에 항상 — 10명이 넘으면 앞 10명 + "외 n명"(누르면 모두). 칩 × 로 빼고, 입력이 비었을 때
 *   Backspace 는 마지막 칩을 뺀다. 펼친 후보에서 이미 선택한 사람은 빼지 않고 체크 표시, 다시 누르면 해제. ③ 폭은 폼의 다른 입력 칸과 같다
 *   (`--field-w`), 열린 목록은 입력 칸 폭(최소 280px) · 최대 240px 스크롤.
 */
export function PersonPickChips({ source, value, onChange, label, disabled, tools, searchLabel = t.search, placeholder, describedBy, focusOnMount, moreText = t.more }: {
  source: string
  value: readonly PickPerson[]
  onChange: (next: PickPerson[]) => void
  label: string
  disabled?: boolean
  /**
   * 칸 위 한 줄(계정 할당 구획의 일괄 버튼, 13-367 ⑤). `results` 는 후보가 펼쳐져 있고 검색어가 있으며 지금 검색어의 결과가 왔을 때만
   * 그 후보(최대 20명), 아니면 null — "검색 결과 n명 추가" 가 검색어 없이 재직자 전원을 넣지 못하게
   */
  tools?: (s: { results: PickPerson[] | null }) => React.ReactNode
  /** 사람이 아닌 후보(계약의 자산, 리뷰 R-370)의 검색 입력 이름 · 안내 글 · 설명 줄 id */
  searchLabel?: string
  placeholder?: string
  describedBy?: string
  /** 접은 칩의 글 — 사람은 "외 n명" */
  moreText?: (n: number) => string
  /** 버튼을 클릭해 이 칸이 나타났을 때 — 사라진 버튼의 초점을 검색 입력으로 옮긴다 */
  focusOnMount?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [q, setQ] = useState('')
  const [active, setActive] = useState(-1)
  const [unfold, setUnfold] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const listId = useId()
  const { rows, fresh } = useCandidates(source, q, open)
  const close = () => { setOpen(false); setActive(-1) }
  // 나타날 때 한 번만 — 나중에 값이 바뀌어도 초점을 옮기지 않는다
  const [grab] = useState(Boolean(focusOnMount))
  useEffect(() => { if (grab) input.current?.focus() }, [grab])
  useOutside(root, open, close)
  const pop = useKeepInView<HTMLDivElement>(open)
  const chosen = new Set(value.map((p) => p.id))
  const items = rows ?? []
  const typed = q.trim() !== ''
  const toggle = (p: PickPerson) => onChange(chosen.has(p.id) ? value.filter((x) => x.id !== p.id) : [...value, p])
  const shown = unfold ? value : value.slice(0, CHIP_FOLD)

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') { e.preventDefault(); close(); return }
    if (e.key === 'Backspace' && q === '' && value.length > 0) { e.preventDefault(); onChange(value.slice(0, -1)); return }
    if (!open && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) { e.preventDefault(); setOpen(true); return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') arrowTo(e, listId, active, items.length, setActive)
    // 폼 안의 칸이다 — Enter 의 기본 동작(폼 제출)은 한글 조합 중이든 아니든 막는다(리뷰 53). 선택은 조합이 끝난 Enter 만
    if (e.key === 'Enter') e.preventDefault()
    if (isSendEnter(e)) {
      const it = items[active] ?? (typed ? items[0] : undefined)
      if (it) toggle(it)
    }
  }

  return (
    // Tab 으로 다음 칸 · [저장] 에 가면 후보를 닫는다 — 열린 채 남으면 초점이 간 버튼을 덮는다. 후보 · 스크롤 막대를 누를 때(relatedTarget 없음)는 그대로
    <div
      className="pick pick--many" role="group" aria-label={label} ref={root} data-leave-value={value.map((x) => x.id).sort().join('|')}
      onBlur={(e) => { if (open && e.relatedTarget && !e.currentTarget.contains(e.relatedTarget)) close() }}
    >
      {tools?.({ results: open && typed && fresh ? items : null })}
      {value.length > 0 && (
        <ul className="pick__chips">
          {shown.map((p) => (
            <li key={p.id} className="pick__chip">
              <span>{p.name}</span>
              {!disabled && <button type="button" aria-label={t.remove(p.name)} onClick={() => onChange(value.filter((x) => x.id !== p.id))}>×</button>}
            </li>
          ))}
          {/* 누르면 칩 전체가 펼쳐지고 다시 누르면 접힌다(13-367 ⑤ — 13-358 숫자 토글과 같은 aria-expanded) */}
          {value.length > CHIP_FOLD && (
            <li>
              <button type="button" className="btn-link" aria-expanded={unfold} onClick={() => setUnfold((u) => !u)}>
                {moreText(value.length - CHIP_FOLD)} <span aria-hidden="true">{unfold ? '▾' : '▸'}</span>
              </button>
            </li>
          )}
        </ul>
      )}
      <div className="pick__box">
        <input
          ref={input} type="search" className="pick__search" value={q} aria-label={`${label} — ${searchLabel}`} disabled={disabled}
          placeholder={placeholder} aria-describedby={describedBy}
          role="combobox" aria-expanded={open && items.length > 0} aria-controls={listId} aria-autocomplete="list" autoComplete="off"
          aria-activedescendant={open && active >= 0 ? `${listId}-${active}` : undefined}
          onClick={() => setOpen(true)} onFocus={() => setOpen(true)}
          onChange={(e) => { setQ(e.target.value); setActive(-1); setOpen(true) }} onKeyDown={onKeyDown}
        />
        {open && (
          <div ref={pop} className="pick__pop">
            <ul id={listId} role="listbox" aria-label={t.results} aria-multiselectable="true" className="pick__list">
              {items.map((p, i) => (
                <li
                  key={p.id} id={`${listId}-${i}`} data-id={p.id} role="option" aria-selected={chosen.has(p.id)}
                  className={i === active ? 'pick__opt on' : 'pick__opt'}
                  onMouseMove={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => toggle(p)}
                >
                  <span className="pick__row">
                    <span className="pick__check" aria-hidden="true">{chosen.has(p.id) ? '✓' : ''}</span>
                    <span className="pick__who"><Candidate p={p} /></span>
                  </span>
                </li>
              ))}
            </ul>
            <p className={typed && fresh && items.length === 0 ? 'pick__empty' : 'sr-only'} role="status">
              {typed && fresh && items.length === 0 ? t.empty : ''}
            </p>
          </div>
        )}
      </div>
    </div>
  )
}
