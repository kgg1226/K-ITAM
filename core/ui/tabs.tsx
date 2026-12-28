import Link from 'next/link'
import type { NavItem } from '@/core/slots'
import { ScrollToNow } from './scroll-to-now'
import { frameText } from '@/core/locales/ko'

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
    <nav className="tabs" aria-label={frameText.tabsNav}>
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
      {/* 좁아 탭 줄을 가로로 밀 때 지금 탭에서 시작(리뷰 R-204) — 지원하는 브라우저는 CSS 가 맡는다 */}
      <ScrollToNow box=".tabs" now=".tabs__on" />
    </nav>
  )
}

/** 화면 안의 탭 하나 — `key` 가 주소의 `?tab=` 값, `count` 는 이름 옆 건수(없으면 비움) */
export type LinkTab = { key: string; label: string; count?: number }

/**
 * **한 화면 안의 탭**(임직원 상세 · 소프트웨어 상세 — 04-architecture "조각을 탭으로", 03-decisions 13-22 · 13-34).
 * 탭 줄은 **링크**다 — 고른 탭이 주소(`?tab=`)에 남고 서버가 고른 탭만 그린다. 주소를 바꾸는 이동이라 ARIA 의 tablist 가
 * 아니라 `nav` + `aria-current` 로 둔다. 위 `Tabs`(화면 묶음 사이의 이동)와 모양 · 쓰임이 달라 따로 둔다.
 */
export function LinkTabs({ tabs, current, href, label }: {
  tabs: readonly LinkTab[]
  /** 고른 탭의 `key` */
  current: string
  /** 탭 링크의 앞부분 — 이 화면의 경로(검색어 없이). 탭을 바꾸면 그 화면의 다른 칸(`?edit=` 등)은 닫힌다 */
  href: string
  /** 탭 줄의 이름(화면 읽기 프로그램용) */
  label: string
}) {
  return (
    <nav className="tabs tabs--panels" aria-label={label}>
      {tabs.map((t) => (
        <Link
          key={t.key}
          href={`${href}?tab=${t.key}`}
          scroll={false}
          className={t.key === current ? 'tabs__on' : undefined}
          aria-current={t.key === current ? 'page' : undefined}
        >
          {t.label}
          {t.count !== undefined && <span className="tabs__count">{t.count}</span>}
        </Link>
      ))}
      <ScrollToNow box=".tabs" now=".tabs__on" />
    </nav>
  )
}
