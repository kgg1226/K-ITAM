import Link from 'next/link'
import { countText } from '@/core/domain/money-view'
import { common } from '@/core/locales/ko'
import { MoreMenu } from './more-menu'
import { splitFilterItems, type StatusItem } from './filter-items'

export type { StatusItem } from './filter-items'

/**
 * **필터 버튼 줄 하나**(03-decisions S-1 1안 · ⑬, step-U U-12a) — 건수가 붙은 버튼, 누르면 곧바로 거른다("적용" 없음).
 * 링크라서 스크립트 없이도 동작하고, 다른 거르기 조건(`keep`)은 그대로 들고 간다. 쪽 번호(`page`)는 버린다 — 걸러진 목록의 1쪽부터 본다.
 * 모든 목록 화면이 이 조각을 쓴다(완료 조건 3-1). 조각 이름은 예전 "상태 버튼" 때의 `StatusFilter` 그대로다(⑬).
 *
 * **한 번에 하나만 고른다** — 여러 개 고르기는 03-decisions 13-7 이 정해지면 새 지적으로 내린다.
 *
 * - `collapseEmpty` — 0건인 버튼을 맨 끝 ⋯ 안으로 접는다(자산 목록만, 13-2). ⋯ 안의 줄도 누르면 곧바로 거르고, 고른 버튼은 접지 않는다.
 * - `clearable` — 고른 버튼을 한 번 더 누르면 풀린다. "전체" 버튼이 없는 줄(비용의 일회성 제외 · 일회성만, 13-5)에 쓴다.
 */
export function StatusFilter({
  path, param, current, items, keep, label, collapseEmpty = false, clearable = false,
}: {
  /** 화면 주소(`/ko/assets` 처럼 언어 포함) */
  path: string
  /** 이 버튼들이 바꾸는 검색 조건 이름(`status` 같은 것) */
  param: string
  current: string | null
  items: StatusItem[]
  /** 그대로 들고 갈 다른 검색 조건 */
  keep: Record<string, string | undefined>
  /** 화면 읽기 프로그램이 읽을 묶음 이름 */
  label: string
  collapseEmpty?: boolean
  clearable?: boolean
}) {
  const href = (value: string | null) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(keep)) if (k !== param && k !== 'page' && v) q.set(k, v)
    if (value !== null) q.set(param, value)
    const s = q.toString()
    return s ? `${path}?${s}` : path
  }
  // 고른 버튼을 다시 누르면 풀리는 줄이면 그 버튼은 조건을 뺀 주소로 간다
  const target = (it: StatusItem) => href(clearable && it.value === current ? null : it.value)
  const { shown, folded } = splitFilterItems(items, current, collapseEmpty)
  return (
    <nav className="status-filter" aria-label={label}>
      {shown.map((it) => {
        const on = it.value === current
        return (
          <Link key={it.value ?? '*'} href={target(it)} className={on ? 'status-btn status-btn--on' : 'status-btn'} aria-current={on ? 'page' : undefined}>
            {it.label}
            <span className="status-btn__count num">{countText(it.count)}</span>
          </Link>
        )
      })}
      {folded.length > 0 && (
        <MoreMenu
          buttonClass="status-btn status-btn--more"
          label={common.moreFilters}
          items={folded.map((it) => ({ label: `${it.label} ${countText(it.count)}`, href: target(it) }))}
        />
      )}
    </nav>
  )
}
