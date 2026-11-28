'use client'

import { useEffect, useRef, useState } from 'react'
import { useRouter } from 'next/navigation'
import { normalizeSearch } from '@/core/domain/search'
import type { SearchGroup, SearchHit } from '@/core/slots'
import { searchText as t } from '@/core/locales/ko'
import { Icon } from './nav-icon'
import { isSendEnter } from './enter-key'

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
 */
export function GlobalSearch({ locale }: { locale: string }) {
  const router = useRouter()
  const root = useRef<HTMLDivElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [q, setQ] = useState('')
  const [groups, setGroups] = useState<SearchGroup[] | null>(null)
  const [open, setOpen] = useState(false)
  const [wide, setWide] = useState(false)
  const [active, setActive] = useState(-1)
  const hits: SearchHit[] = (groups ?? []).flatMap((g) => g.hits)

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
        input.current?.focus()
      }
    }
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) { setOpen(false); setWide(false) }
    }
    document.addEventListener('keydown', onKey)
    document.addEventListener('mousedown', onDown)
    return () => { document.removeEventListener('keydown', onKey); document.removeEventListener('mousedown', onDown) }
  }, [])

  function go(hit: SearchHit) {
    setOpen(false); setWide(false); setQ(''); setGroups(null)
    input.current?.blur()
    router.push(`/${locale}${hit.href}`)
  }

  function onKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'Escape') { setOpen(false); setWide(false); input.current?.blur(); return }
    if (e.key === 'ArrowDown' && hits.length > 0) { e.preventDefault(); setOpen(true); setActive((i) => (i + 1) % hits.length) }
    if (e.key === 'ArrowUp' && hits.length > 0) { e.preventDefault(); setOpen(true); setActive((i) => (i <= 0 ? hits.length - 1 : i - 1)) }
    // 한글 조합 중의 Enter 는 글자 확정이다 — 덜 친 검색어로 첫 결과에 가지 않는다(isSendEnter)
    if (isSendEnter(e)) {
      e.preventDefault()
      const hit = hits[active] ?? hits[0]
      if (hit) go(hit)
    }
  }

  const ready = normalizeSearch(q) !== null && groups !== null
  let n = -1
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
          aria-expanded={open && ready}
          aria-controls="gsearch-pop"
          aria-activedescendant={active >= 0 ? `gsearch-${active}` : undefined}
          role="combobox"
          aria-autocomplete="list"
          autoComplete="off"
          onChange={(e) => {
            setQ(e.target.value)
            if (!normalizeSearch(e.target.value)) { setGroups(null); setOpen(false) }
          }}
          onFocus={() => { if (ready) setOpen(true) }}
          onKeyDown={onKeyDown}
        />
        <kbd className="gsearch__kbd" aria-hidden="true">/</kbd>
      </label>
      {open && ready && (
        <div id="gsearch-pop" className="pop gsearch__pop" role="listbox" aria-label={t.results}>
          {hits.length === 0 ? <p className="pop__empty">{t.empty}</p> : groups!.map((g) => (
            <section key={g.kind} className="gsearch__group" aria-label={g.label}>
              <h3>{g.label}</h3>
              <ul>
                {g.hits.map((h) => {
                  n += 1
                  const i = n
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
