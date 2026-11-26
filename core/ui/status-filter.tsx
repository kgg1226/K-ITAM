import Link from 'next/link'
import { countText } from '@/core/domain/money-view'

/** 상태 버튼 하나 — `value` 가 null 이면 "전체"(그 거르기를 뺀다). */
export type StatusItem = { value: string | null; label: string; count: number }

/**
 * **상태 버튼 하나**(03-decisions S-1 1안, step-U U-12a) — 건수가 붙은 버튼, 누르면 곧바로 거른다("적용" 없음).
 * 링크라서 스크립트 없이도 동작하고, 다른 거르기 조건(`keep`)은 그대로 들고 간다. 쪽 번호(`page`)는 버린다 — 걸러진 목록의 1쪽부터 본다.
 * 모든 목록 화면이 이 조각을 쓴다(완료 조건 3-1).
 */
export function StatusFilter({
  path, param, current, items, keep, label,
}: {
  /** 화면 주소(`/ko/assets` 처럼 언어 포함) */
  path: string
  /** 이 버튼들이 바꾸는 검색 조건 이름(`opStatus` 같은 것) */
  param: string
  current: string | null
  items: StatusItem[]
  /** 그대로 들고 갈 다른 검색 조건 */
  keep: Record<string, string | undefined>
  /** 화면 읽기 프로그램이 읽을 묶음 이름 */
  label: string
}) {
  const href = (value: string | null) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(keep)) if (k !== param && k !== 'page' && v) q.set(k, v)
    if (value !== null) q.set(param, value)
    const s = q.toString()
    return s ? `${path}?${s}` : path
  }
  return (
    <nav className="status-filter" aria-label={label}>
      {items.map((it) => {
        const on = it.value === current
        return (
          <Link key={it.value ?? '*'} href={href(it.value)} className={on ? 'status-btn status-btn--on' : 'status-btn'} aria-current={on ? 'page' : undefined}>
            {it.label}
            <span className="status-btn__count num">{countText(it.count)}</span>
          </Link>
        )
      })}
    </nav>
  )
}
