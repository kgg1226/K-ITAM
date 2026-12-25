'use client'

import { usePathname } from 'next/navigation'
import type { NavSection } from '@/core/slots'
import { currentRoot, stripLocale, type NavMatch } from '@/core/domain/nav'
import { Icon } from './nav-icon'
import { frameText } from '@/core/locales/ko'

/**
 * 사이드바 메뉴. **묶음과 권한은 서버가 정해 넘긴다** — 여기서는 지금 위치만 표시한다(rulebook 04-ui
 * "지금 위치"). 레이아웃은 서버 컴포넌트라 지금 경로를 모르므로 이 조각만 클라이언트다.
 *
 * `matches` 는 볼 수 있는 화면 전부(탭 포함)와 그 화면이 표시할 사이드바 항목이다. 프로필 메뉴의 화면은
 * 사이드바 항목이 아니므로 아무것도 표시하지 않는다.
 */
export function SidebarNav({
  sections, matches, locale,
}: { sections: NavSection[]; matches: NavMatch[]; locale: string }) {
  const here = currentRoot(stripLocale(usePathname() ?? '/'), matches)
  return (
    <nav aria-label={frameText.mainNav} className="side__nav">
      {sections.map((s, n) => (
        // 머리 없는 아래 칸(조직 · 분류 · 기록, 리뷰 R-50)은 머리 대신 띄움으로 위 묶음과 가른다(그림 U8)
        <div key={s.label ?? `top-${n}`} className={!s.label && n > 0 ? 'nav__section nav__section--apart' : 'nav__section'}>
          {s.label && <p className="nav__head">{s.label}</p>}
          {s.items.map((i) => (
            <a
              key={i.href}
              href={`/${locale}${i.href}`}
              className={i.href === here ? 'nav__item nav__on' : 'nav__item'}
              aria-current={i.href === here ? 'page' : undefined}
            >
              {i.icon && <Icon name={i.icon} />}
              {i.label}
            </a>
          ))}
        </div>
      ))}
    </nav>
  )
}
