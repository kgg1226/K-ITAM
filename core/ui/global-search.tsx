'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { normalizeSearch } from '@/core/domain/search'
import { GUIDE_OPEN_EVENT, TASK_GUIDE_EVENT, matchTasks, type TaskStepView, type TaskView } from '@/core/domain/task-guide'
import type { SearchGroup, SearchHit } from '@/core/slots'
import { searchText as t, taskGuideText as g } from '@/core/locales/ko'
import { Icon } from './nav-icon'
import { isSendEnter } from './enter-key'
import { leaveThen } from './leave-guard'

/** 입력이 멈추고 찾기까지 기다리는 시간(screens "전체 검색"). */
const WAIT_MS = 300

/** 글자를 치는 칸 — `/` 키를 가로채지 않는다. */
function typing(el: EventTarget | null): boolean {
  if (!(el instanceof HTMLElement)) return false
  return el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
}

/**
 * 상단 전체 검색(screens "전체 검색", step-U U-10). 두 글자부터, 입력이 멈추고 0.3초 뒤 `/api/search` 로 찾는다. 결과는 칸 아래
 * 팝업 — 묶음(자산 · 사람 · 소프트웨어)마다 5건. 화살표로 고르고 Enter 로 연다(고른 것이 없으면 첫 줄). Esc · 바깥 누르기로
 * 닫는다. `/` 키로 칸에 들어간다. 720px 아래에서는 돋보기 단추를 누르면 칸이 펼쳐진다. **무엇을 볼 수 있는지는 서버가 정한다.**
 *
 * **업무 안내**(screens "업무 안내", flows/core-common 49 · 리뷰 R-343) — 서버(레이아웃)가 판정해 넘긴 `tasks` 를 같은 팝업의 맨 위
 * 묶음으로 보인다. 칸이 비어 있거나 한 글자일 때 칸을 클릭하거나 `/` · 아래 화살표를 누르면 업무 전체, 두 글자부터는 이름이 맞는
 * 업무만(브라우저에서 맞춘다 — `/api/search` 요청은 그대로). Tab 으로 초점만 옮기면 열지 않는다. 프로필 메뉴 · 시작 순서 카드의
 * "업무 안내" 는 `TASK_GUIDE_EVENT` 로 연다. 화면을 옮기지 않는 단계(의견 보내기)는 `GUIDE_OPEN_EVENT` 를 보낸다
 */
export function GlobalSearch({ locale, tasks }: { locale: string; tasks: TaskView[] }) {
  const router = useRouter()
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [groups, setGroups] = useState<SearchGroup[] | null>(null)
  const [open, setOpen] = useState(false)
  const [wide, setWide] = useState(false)
  const [active, setActive] = useState(-1)
  // 업무 전체를 보이는 중인가 — 칸이 비어 있거나 한 글자일 때 클릭 · `/` · 아래 화살표 · "업무 안내" 로 켠다
  const [guide, setGuide] = useState(false)
  const term = normalizeSearch(q)
  const shown: TaskView[] = term ? matchTasks(tasks, q) : guide ? tasks : []
  const ready = term !== null && groups !== null
  const hits: SearchHit[] = ready ? groups!.flatMap((x) => x.hits) : []
  // 화살표가 오가는 차례 — 업무의 단계가 먼저, 그다음 객체 결과(screens "업무 안내")
  const steps: TaskStepView[] = shown.flatMap((x) => x.steps)
  const count = steps.length + hits.length
  const visible = open && (shown.length > 0 || ready)

  // 입력이 멈추면 찾는다. 두 글자에 못 미치면 요청을 보내지 않는다.
  useEffect(() => {
    const term = normalizeSearch(q)
    if (!term) return
    const ctrl = new AbortController()
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(term)}`, { signal: ctrl.signal })
        if (!res.ok) return
        setGroups(await res.json())
        setActive(-1)
        setOpen(true)
      } catch {
        // 중간에 바뀐 검색어 — 앞 요청은 버린다
      }
    }, WAIT_MS)
    return () => { clearTimeout(timer); ctrl.abort() }
  }, [q])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey && !typing(e.target)) {
        e.preventDefault()
        setWide(true)
        setGuide(true)
        setOpen(true)
        input.current?.focus()
      }
    }
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) { setOpen(false); setWide(false); setGuide(false) }
    }
    // 프로필 메뉴 · 시작 순서 카드의 "업무 안내" — 720px 이하에서는 접힌 칸을 먼저 펼친다
    const onGuide = () => {
      setWide(true); setGuide(true); setOpen(true); setActive(-1)
      setTimeout(() => input.current?.focus(), 0)
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    window.addEventListener(TASK_GUIDE_EVENT, onGuide)
    return () => {
      document.removeEventListener('keydown', onKey)
      document.removeEventListener('mousedown', onDown)
      window.removeEventListener(TASK_GUIDE_EVENT, onGuide)
    }
  }, [])

  function close() {
    setOpen(false); setWide(false); setGuide(false); setQ(''); setGroups(null); setActive(-1)
    input.current?.blur()
  }

  function go(hit: SearchHit) {
    close()
    leaveThen(() => router.push(`/${locale}${hit.href}`))
  }

  /** 업무 단계 — 주소면 그 화면으로, 창이면 화면을 옮기지 않고 그 창을 가진 조각에 알린다 */
  function goStep(step: TaskStepView) {
    close()
    if (step.open) window.dispatchEvent(new CustomEvent(GUIDE_OPEN_EVENT, { detail: step.open }))
    else if (step.href) { const to = `/${locale}${step.href}`; leaveThen(() => router.push(to)) }
  }

  function pick(i: number) {
    if (i < steps.length) goStep(steps[i]!)
    else if (hits[i - steps.length]) go(hits[i - steps.length]!)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') { setOpen(false); setWide(false); setGuide(false); setActive(-1); input.current?.blur(); return }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      // 닫혀 있으면 먼저 연다 — 칸이 비어 있거나 한 글자면 업무 전체
      if (!visible) {
        if (!term && tasks.length > 0) { e.preventDefault(); setGuide(true); setOpen(true); setActive(-1) }
        else if (ready) { e.preventDefault(); setOpen(true) }
        return
      }
      if (count === 0) return
      e.preventDefault()
      setActive((i) => (e.key === 'ArrowDown' ? (i + 1) % count : i <= 0 ? count - 1 : i - 1))
      return
    }
    // 한글 조합 중의 Enter 는 글자 확정이다 — 덜 친 검색어로 첫 결과에 가지 않는다(isSendEnter)
    if (isSendEnter(e)) {
      e.preventDefault()
      if (visible && active >= 0 && active < count) { pick(active); return }
      // 선택하지 않은 Enter — 첫 객체 결과, 없으면 첫 업무의 첫 단계. 칸이 비어 있으면 아무것도 하지 않는다
      if (!term) return
      if (hits[0]) go(hits[0])
      else if (steps[0]) goStep(steps[0])
    }
  }

  // 선택지 번호 — 업무 단계가 0 부터, 객체 결과는 그 뒤. 그리는 도중에 셈을 바꾸지 않도록 먼저 정한다
  const taskStart = shown.map((_, ti) => shown.slice(0, ti).reduce((a, x) => a + x.steps.length, 0))
  const groupStart = (groups ?? []).map((_, gi) => steps.length + (groups ?? []).slice(0, gi).reduce((a, x) => a + x.hits.length, 0))
  return (
    <div className={wide ? 'gsearch gsearch--open' : 'gsearch'} ref={root}>
      <button type="button" className="gsearch__toggle" aria-label={t.open} onClick={() => { setWide(true); setTimeout(() => input.current?.focus(), 0) }}>
        <Icon name="search" />
      </button>
      <label className="gsearch__box">
        <Icon name="search" size={15} />
        <input
          ref={input}
          type="search"
          value={q}
          placeholder={t.placeholder}
          aria-label={t.placeholder}
          aria-expanded={visible}
          aria-controls="gsearch-pop"
          aria-activedescendant={active >= 0 ? `gsearch-${active}` : undefined}
          role="combobox"
          aria-autocomplete="list"
          autoComplete="off"
          onChange={(e) => {
            setQ(e.target.value)
            setActive(-1)
            if (!normalizeSearch(e.target.value)) setGroups(null)
            setOpen(true)
          }}
          // Tab 으로 초점만 옮기면 업무 전체를 열지 않는다 — 지난 결과가 있을 때만 다시 보인다
          onFocus={() => { if (ready) setOpen(true) }}
          onClick={() => { if (!term && tasks.length > 0) setGuide(true); setOpen(true) }}
          onKeyDown={onKeyDown}
        />
        <kbd className="gsearch__kbd" aria-hidden="true">/</kbd>
      </label>
      {visible && (
        <div id="gsearch-pop" className={shown.length > 0 ? 'pop gsearch__pop gsearch__pop--tasks' : 'pop gsearch__pop'} role="listbox" aria-label={t.results}>
          {shown.length > 0 && (
            <div className="gsearch__group gsearch__tasks">
              <h3>{g.title}</h3>
              {shown.map((task, ti) => (
                <div key={task.id} className="gsearch__task" role="group" aria-labelledby={`gsearch-task-${task.id}`}>
                  <span id={`gsearch-task-${task.id}`} className="gsearch__task-name">{task.name}</span>
                  <span className="gsearch__steps">
                    {task.steps.map((st, j) => {
                      const i = taskStart[ti]! + j
                      const props = {
                        id: `gsearch-${i}`, role: 'option' as const, 'aria-selected': i === active, tabIndex: -1,
                        className: i === active ? 'gsearch__step on' : 'gsearch__step',
                        onMouseEnter: () => setActive(i),
                      }
                      return (
                        <span key={st.id} className="gsearch__step-wrap">
                          {j > 0 && <span className="gsearch__arrow" aria-hidden="true">→</span>}
                          {st.href
                            ? <a {...props} href={`/${locale}${st.href}`} onClick={(e) => { e.preventDefault(); goStep(st) }}>{st.label}</a>
                            : <button {...props} type="button" onClick={() => goStep(st)}>{st.label}</button>}
                        </span>
                      )
                    })}
                  </span>
                </div>
              ))}
            </div>
          )}
          {ready && hits.length === 0 && shown.length === 0 && <p className="pop__empty">{t.empty}</p>}
          {ready && groups!.map((grp, gi) => grp.hits.length > 0 && (
            <section key={grp.kind} className="gsearch__group" aria-label={grp.label}>
              <h3>{grp.label}</h3>
              <ul>
                {grp.hits.map((h, hi) => {
                  const i = groupStart[gi]! + hi
                  return (
                    <li key={`${h.kind}-${h.id}`} id={`gsearch-${i}`} role="option" aria-selected={i === active}>
                      <a
                        href={`/${locale}${h.href}`}
                        className={i === active ? 'gsearch__hit on' : 'gsearch__hit'}
                        onMouseEnter={() => setActive(i)}
                        onClick={(e) => { e.preventDefault(); go(h) }}
                      >
                        <span className="gsearch__label">{h.label}{h.tag && <span className="tag">{h.tag}</span>}</span>
                        {h.sub && <span className="gsearch__sub">{h.sub}</span>}
                      </a>
                    </li>
                  )
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  )
}
