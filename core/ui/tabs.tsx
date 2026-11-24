import Link from 'next/link'
import type { NavItem } from '@/core/slots'

/**
 * 묶음 안의 화면을 나란히 보여준다. **core 에 두는 이유**는 여러 모듈 화면이
 * 같은 모양을 써야 하기 때문이고, 모듈을 import 하지 않으므로 규칙 4 를 지킨다 —
 * 받는 것은 `NavItem` 목록뿐이다.
 *
 * `current` 는 지금 화면의 href(`/contracts`). 묶음의 상위 화면도 탭에 들어오므로
 * 탭에서 돌아올 길이 있다.
 */
export function Tabs({
  items, current, locale, marks, always,
}: {
  items: Pick<NavItem, 'href' | 'label' | 'tab'>[]
  current: string
  locale: string
  /** 탭 이름 옆에 붙일 꼬리표 — 관리자 설정의 "조회"(단계 U-6). href → 글 */
  marks?: Record<string, string>
  /** 탭이 하나여도 그린다 — 관리자 설정은 탭 하나만 열려도 어느 탭인지 보여야 한다 */
  always?: boolean
}) {
  if (items.length < (always ? 1 : 2)) return null
  return (
    <nav className="tabs" aria-label="화면 묶음">
      {items.map((i) => (
        <Link
          key={i.href}
          href={`/${locale}${i.href}`}
          className={i.href === current ? 'tabs__on' : undefined}
          aria-current={i.href === current ? 'page' : undefined}
        >
          {i.tab ?? i.label}
          {marks?.[i.href] && <span className="tag tag--quiet tabs__mark">{marks[i.href]}</span>}
        </Link>
      ))}
    </nav>
  )
}
