'use client'

import Link from 'next/link'
import { useEffect, useRef, useState } from 'react'
import { common } from '@/core/locales/ko'

/** 더 보기(⋯) 안의 한 줄 — 링크만 둔다(서버 화면에서도 넘길 수 있게). `danger` 는 퇴사 처리처럼 되돌리기 어려운 일. */
export type MoreItem = { label: string; href: string; danger?: boolean }

/**
 * 화면 머리의 더 보기(⋯) — 03-decisions S-2 2안. 주 버튼 하나 밖의 일은 여기에 둔다.
 * 바깥을 누르거나 Esc 를 누르면 닫힌다(상단 프로필 메뉴와 같은 동작).
 */
export function MoreMenu({ items, buttonClass = 'btn more__btn', label = common.more }: {
  items: MoreItem[]
  /** 단추 모양 — 머리에서는 버튼, 필터 버튼 줄에서는 필터 버튼과 같은 모양(0건 접기, 03-decisions 13-2) */
  buttonClass?: string
  /** 화면 읽기 프로그램이 읽을 이름 */
  label?: string
}) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => { if (root.current && !root.current.contains(e.target as Node)) setOpen(false) }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="more" ref={root}>
      <button
        type="button" className={buttonClass} aria-haspopup="menu" aria-expanded={open} aria-label={label}
        onClick={() => setOpen((o) => !o)}
      >
        ⋯
      </button>
      <nav className={open ? 'pop pop--more' : 'pop pop--more pop--closed'} aria-label={label}>
        {items.map((m) => (
          <Link key={m.href + m.label} href={m.href} className={m.danger ? 'pop__item pop__item--danger' : 'pop__item'} onClick={() => setOpen(false)}>
            {m.label}
          </Link>
        ))}
      </nav>
    </div>
  )
}
