'use client'

import { useRouter } from 'next/navigation'
import type { KeyboardEvent, MouseEvent, ReactNode } from 'react'

/**
 * 소프트웨어 현황 표의 행(03-decisions 13-251, sw-list-1217 README "할당 영역 — 행을 누르면 열림", 리뷰 R-189).
 * 행의 빈 곳을 누르면 `href` 로 간다 — 쓰기 권한이 있으면 할당 영역을 여닫는 주소, 없으면 소프트웨어 상세. 어느 쪽인지는 서버가 정해 넘긴다.
 * 행 안의 다른 링크 · 버튼(책임자 · 이용자 수 · 이름 버튼)은 제 동작을 한다 — 그 위를 누른 것이면 행은 움직이지 않는다.
 * 키보드는 행이 아니라 이름(버튼 · 링크)이 받는다 — 표 행에 초점을 주지 않는다.
 */
export function ClickRow({ href, current, children }: { href: string; current: boolean; children: ReactNode }) {
  const router = useRouter()
  const onClick = (e: MouseEvent<HTMLTableRowElement>) => {
    if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
    if (e.target instanceof Element && e.target.closest('a, button, input, select, textarea, label')) return
    // 글자를 고르려고 끈 것이면 이동하지 않는다
    if (window.getSelection()?.toString()) return
    router.push(href, { scroll: false })
  }
  return (
    <tr className={`software__row${current ? ' is-current' : ''}`} onClick={onClick}>
      {children}
    </tr>
  )
}

/**
 * 쓰기 권한이 있을 때의 소프트웨어 이름 — 할당 영역을 여닫는 버튼(`aria-expanded` · `aria-controls`). Enter · Space 는 버튼이 그대로 받는다.
 * 여닫기는 주소 `?assign=` 이 맡는다(04-ui "펼침 · 팝업").
 */
export function AssignName({ href, open, children }: { href: string; open: boolean; children: ReactNode }) {
  const router = useRouter()
  const go = () => router.push(href, { scroll: false })
  const onKey = (e: KeyboardEvent<HTMLButtonElement>) => {
    if (e.key === 'Enter') { e.preventDefault(); go() }
  }
  return (
    <button
      type="button" className="software__open" onClick={go} onKeyDown={onKey}
      aria-expanded={open} aria-controls={open ? 'assign-panel' : undefined}
    >
      {children}
    </button>
  )
}
