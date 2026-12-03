'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import type { MouseEvent, ReactNode } from 'react'
import { nextFilterQuery, type FilterLine, type FilterMove } from '@/core/domain/multi-filter'

/**
 * 필터 버튼이 누를 때 다음 주소를 만드는 데 쓰는 값 — 서버 화면이 넘긴다(직렬화할 수 있는 값만). `keepKeys` 는 들고 갈 다른 조건의
 * 이름(서버 링크의 `keep` 과 같은 이름들)
 */
export type FreshFilter = { path: string; line: FilterLine; move: FilterMove; keepKeys: readonly string[] }

/**
 * 누를 때의 주소에서 다음 주소를 만든다(리뷰 R-63 아). 새 탭 · 새 창으로 여는 누름(가운데 단추 · Ctrl · ⌘ · Shift · Alt)은
 * 브라우저에 맡긴다 — 그때는 그린 링크(`href`)가 간다.
 */
export function freshFilterClick(e: MouseEvent<HTMLAnchorElement>, fresh: FreshFilter, push: (url: string) => void): boolean {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return false
  e.preventDefault()
  const s = nextFilterQuery(new URLSearchParams(window.location.search), fresh.line, fresh.move, fresh.keepKeys).toString()
  push(s ? `${fresh.path}?${s}` : fresh.path)
  return true
}

/**
 * **필터 버튼의 링크**(03-decisions 13-7, 리뷰 R-63 아). 그린 링크(`href`)는 스크립트가 없을 때와 새 탭으로 열 때 쓰고, 그냥 누르면
 * **누를 때의 주소**에서 다음 주소를 다시 만든다 — 주소가 바뀐 직후 화면이 아직 다시 그려지기 전의 링크는 앞 상태를 가리킨다.
 */
export function FilterLink({ href, fresh, className, current, label, children }: {
  href: string
  fresh: FreshFilter
  className: string
  /** 지금 골라진 버튼(`aria-current`) */
  current?: boolean
  /** 화면 읽기 프로그램이 읽을 이름 — 글자와 다를 때(OR · AND) */
  label?: string
  children: ReactNode
}) {
  const router = useRouter()
  return (
    <Link
      href={href} className={className} aria-current={current ? 'true' : undefined} aria-label={label}
      onClick={(e) => { freshFilterClick(e, fresh, router.push) }}
    >
      {children}
    </Link>
  )
}
