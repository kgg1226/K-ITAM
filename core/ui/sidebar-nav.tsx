'use client'

import { usePathname } from 'next/navigation'
import type { NavSection } from '@/core/slots'
import { currentRoot, stripLocale, type NavMatch } from '@/core/domain/nav'

/**
 * 사이드바 메뉴. **묶음과 권한은 서버가 정해 넘긴다** — 여기서는 지금 위치만 표시한다(rulebook 04-ui
 * "지금 위치"). 레이아웃은 서버 컴포넌트라 지금 경로를 모르므로 이 조각만 클라이언트다.
 *
 * `matches` 는 볼 수 있는 화면 전부(탭 포함)와 그 화면이 표시할 사이드바 항목이다.
 */
export function SidebarNav({
  sections, matches, locale,
}: { sections: NavSection[]; matches: NavMatch[]; locale: string }) {
  const here = currentRoot(stripLocale(usePathname() ?? '/'), matches)
  return (
    <nav aria-label="메뉴">
      {sections.map((s, idx) => (
        <div key={s.label ?? 'tail'} className="nav__section">
          {s.label ? <p className="nav__head">{s.label}</p> : idx > 0 && <hr className="nav__split" />}
          {s.items.map((i) => (
            <a
              key={i.href}
              href={`/${locale}${i.href}`}
              className={i.href === here ? 'nav__on' : undefined}
              aria-current={i.href === here ? 'page' : undefined}
            >
              {i.label}
            </a>
          ))}
        </div>
      ))}
    </nav>
  )
}
