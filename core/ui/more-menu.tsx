'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { common } from '@/core/locales/ko'
import { freshFilterClick, type FreshFilter } from './filter-link'
import { useKeepInView } from './keep-in-view'

/**
 * 더 보기(⋯) 안의 한 줄. 서버 화면은 링크(`href`)만 넘길 수 있다. 클라이언트 화면은 누르면 바로 하는 일(`onSelect` — 순서 바꾸기 ·
 * 삭제처럼 주소가 없는 일)도 넘긴다. `danger` 는 퇴사 처리 · 삭제처럼 되돌리기 어려운 일.
 */
export type MoreItem = { label: string; danger?: boolean } & (
  /** `fresh` — 필터 버튼 줄의 접힌 버튼. 누를 때의 주소에서 다음 주소를 만든다(리뷰 R-63 아) */
  | { href: string; fresh?: FreshFilter }
  /** `title` — 흐린 줄이 왜 흐린지(예 보안 사고 "실제 사고로 변경" 은 자산이 없으면 흐림, 03-flows 8) */
  | { onSelect: () => void; disabled?: boolean; title?: string }
  /**
   * `post` — 서버 화면이 넘기는 "누르면 바로 하는 일"(확인 창 없음, 예 임직원 상세 [대상 아님] — 13-357 ⑦). 그 주소에 본문을 POST 하고,
   * 되면 `then` 으로 옮긴다. 안 되면 메뉴 아래에 오류 한 줄
   */
  | { post: string; body: Record<string, unknown>; then: string }
)

/**
 * 화면 머리의 더 보기(⋯) — 03-decisions S-2 2안. 주 버튼 하나 밖의 일은 여기에 둔다.
 * 바깥을 누르거나 Esc 를 누르면 닫힌다(상단 프로필 메뉴와 같은 동작). **Esc 로 닫을 때 초점이 메뉴 안에 있었으면 ⋯ 단추로 돌린다** —
 * 닫힌 줄에 초점이 남으면 문서 처음으로 가 버린다(WCAG 2.4.3, 리뷰 78 — 속성 정의의 "삭제" 가 ⋯ 안에만 있다).
 */
export function MoreMenu({ items, buttonClass = 'btn more__btn', label = common.more, buttonId, row = false }: {
  items: MoreItem[]
  /** 단추 모양 — 머리에서는 버튼, 필터 버튼 줄에서는 필터 버튼과 같은 모양(0건 접기, 03-decisions 13-2) */
  buttonClass?: string
  /** 화면 읽기 프로그램이 읽을 이름 */
  label?: string
  /** ⋯ 단추의 id — 메뉴가 연 칸이 닫힌 뒤 초점을 이 단추로 돌려줄 때(소프트웨어 상세의 플랜 수정 · 삭제) */
  buttonId?: string
  /**
   * 표의 줄 끝 ⋯ — 메뉴를 버튼의 **왼쪽 같은 높이**에 연다(rulebook 04-ui "펼침 · 팝업", 리뷰 R-402). 가로 스크롤 상자(`overflow-x: auto`)는
   * 세로로 넘친 내용도 잘라내므로 아래로 열면 마지막 줄의 메뉴가 보이지 않는다. 항목 2 ~ 3개는 가로 한 줄
   */
  row?: boolean
}) {
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const router = useRouter()
  const root = useRef<HTMLDivElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const pop = useKeepInView<HTMLElement>(open)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      const inside = root.current?.contains(document.activeElement) ?? false
      setOpen(false)
      if (inside) button.current?.focus()
    }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className={row ? 'more more--row' : 'more'} ref={root}>
      <button
        ref={button} type="button" id={buttonId} className={buttonClass} aria-haspopup="menu" aria-expanded={open} aria-label={label}
        onClick={() => setOpen((o) => !o)}
      >
        ⋯
      </button>
      <nav ref={pop} className={open ? 'pop pop--more' : 'pop pop--more pop--closed'} aria-label={label}>
        {items.map((m) => {
          const cls = m.danger ? 'pop__item pop__item--danger' : 'pop__item'
          return 'href' in m ? (
            <Link key={m.href + m.label} href={m.href} className={cls} onClick={(e) => {
              setOpen(false)
              if (m.fresh) freshFilterClick(e, m.fresh, router.push)
            }}>
              {m.label}
            </Link>
          ) : 'post' in m ? (
            <button key={m.label} type="button" className={cls} disabled={busy}
              onClick={async () => {
                setOpen(false); setBusy(true); setError('')
                const res = await fetch(m.post, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(m.body) })
                setBusy(false)
                if (!res.ok) {
                  const j = await res.json().catch(() => ({})) as { message?: string }
                  setError(j.message ?? common.failed)
                  return
                }
                router.push(m.then)
                router.refresh()
              }}>
              {m.label}
            </button>
          ) : (
            <button key={m.label} type="button" className={cls} disabled={m.disabled} title={m.title}
              onClick={() => { setOpen(false); m.onSelect() }}>
              {m.label}
            </button>
          )
        })}
      </nav>
      {error && <p className="more__error" role="alert">{error}</p>}
    </div>
  )
}
