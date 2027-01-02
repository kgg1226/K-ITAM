'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { usePathname } from 'next/navigation'
import { signOut } from '@/lib/auth-client'
import { forgetLists } from './list-return'
import { currentMatch, stripLocale, type NavMatch } from '@/core/domain/nav'
import type { NavLink } from '@/core/slots'
import type { BellDto } from '@/core/app/notify/inbox'
import { topBarText as t } from '@/core/locales/ko'
import { showDate } from './date'
import { Icon } from './nav-icon'
import { GlobalSearch } from './global-search'
import { useKeepInView } from './keep-in-view'
import { leaveNow, leaveThen } from './leave-guard'
import { TASK_GUIDE_EVENT, type TaskView } from '@/core/domain/task-guide'

export type Me = { name: string; email: string; roleLabel: string }

/** 안 읽은 수의 표시 — 99 를 넘으면 "99+"(05-questions U1-6). */
export function unreadBadge(n: number): string | null {
  if (n <= 0) return null
  return n > 99 ? '99+' : String(n)
}

/**
 * 우상단 — 지금 위치(경로) · 알림 종 버튼 · 프로필 메뉴(screens.md "공통 뼈대", rulebook 04-ui).
 * **무엇을 볼 수 있는지는 서버가 정해 넘긴다** — 메뉴 · 경로 · 최근 알림 모두. 여기서는 지금 경로를 고르고
 * 팝업을 여닫기만 한다.
 *
 * 팝업 규칙(04-ui "펼침 · 팝업") — 누르면 열리고 다시 누르면 닫힌다. 다른 팝업이 열려 있으면 그것을 닫고 연다.
 * 바깥을 누르거나 Esc 를 누르면 닫는다.
 */
export function TopBar({
  matches, locale, bell, me, profileMenu, tasks, actions,
}: {
  matches: NavMatch[]; locale: string; bell: BellDto | null; me: Me; profileMenu: NavLink[]
  /** 업무 안내(screens "업무 안내", 리뷰 R-343) — 레이아웃이 권한 · 기능 · 연결된 임직원으로 판정해 넘긴 업무. 비면 프로필 메뉴 줄도 없다 */
  tasks: TaskView[]
  /**
   * 머리 자리(`top.actions`)의 조각 — 레이아웃(서버)이 그려 넘긴다. 머리는 클라이언트라 모듈을 모르고 받은 것만 놓는다
   * (04-architecture, 리뷰 R-46 — 의견 보내기). 알림 종 버튼과 프로필 사이에 선다.
   */
  actions?: ReactNode
}) {
  const trail = currentMatch(stripLocale(usePathname() ?? '/'), matches)?.trail ?? []
  const [open, setOpen] = useState<'bell' | 'profile' | null>(null)
  const root = useRef<HTMLDivElement>(null)
  // 폰 너비에서 종 · 프로필 상자가 왼쪽 밖으로 나가지 않게(리뷰 R-404)
  const bellPop = useKeepInView<HTMLElement>(open === 'bell')
  const mePop = useKeepInView<HTMLElement>(open === 'profile')

  useEffect(() => {
    if (!open) return
    const onDown = (e: MouseEvent) => {
      if (root.current && !root.current.contains(e.target as Node)) setOpen(null)
    }
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null) }
    document.addEventListener('mousedown', onDown)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onDown)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  const toggle = (which: 'bell' | 'profile') => setOpen((o) => (o === which ? null : which))
  const href = (p: string) => `/${locale}${p}`
  const badge = bell ? unreadBadge(bell.unread) : null

  async function logout() {
    // 로그아웃은 기록하지 않는다 — 세션만 지운다(05-questions U1-4).
    await signOut().catch(() => null)
    // 목록 주소에 검색어(사람 이름)가 들어갈 수 있어 로그아웃 때 삭제한다(13-439 · 리뷰 R-400)
    forgetLists()
    leaveNow(() => window.location.assign(href('/login')))
  }

  return (
    <header className="top">
      <nav className="top__crumb" aria-label={t.crumbNav}>
        {trail.map((c, i) => (
          <span key={`${i}-${c}`} className={i === trail.length - 1 ? 'top__here' : undefined}>
            {i > 0 && <span className="top__sep" aria-hidden="true">›</span>}
            {c}
          </span>
        ))}
      </nav>

      {/* 전체 검색 — 경로 오른쪽 · 종 버튼 왼쪽(screens "전체 검색", 단계 U-10) */}
      <GlobalSearch locale={locale} tasks={tasks} />

      <div className="top__tools" ref={root}>
        {bell && (
          <div className="top__wrap">
            <button
              type="button"
              className="top__icon"
              aria-label={t.bell(bell.unread, badge)}
              aria-expanded={open === 'bell'}
              aria-haspopup="dialog"
              onClick={() => toggle('bell')}
            >
              <Icon name="bell" />
              {badge && <span className="top__dot">{badge}</span>}
            </button>
            <section ref={bellPop} className={open === 'bell' ? 'pop pop--bell' : 'pop pop--bell pop--closed'} aria-label={t.bellTitle}>
              <div className="pop__head">
                <strong>{t.bellTitle}</strong>
                <span className="pop__muted">{t.unread(bell.unread)}</span>
              </div>
              {bell.items.length === 0 ? (
                <p className="pop__empty">{t.bellEmpty}</p>
              ) : (
                <ul className="pop__list">
                  {bell.items.map((n) => (
                    <li key={n.id}>
                      <a href={href('/notifications')} className={n.read ? undefined : 'pop__unread'}>
                        <span className={n.read ? 'pop__mark' : 'pop__mark pop__mark--on'} aria-hidden="true" />
                        <span>
                          <span className="pop__line">
                            <b>{n.kindLabel}</b> · {n.title}
                            {!n.read && <span className="sr-only"> ({t.unreadMark})</span>}
                          </span>
                          <span className="pop__time">{showDate(n.receivedAt)}</span>
                        </span>
                      </a>
                    </li>
                  ))}
                </ul>
              )}
              <a className="pop__all" href={href('/notifications')}>{t.bellAll}</a>
            </section>
          </div>
        )}

        {actions}

        <div className="top__wrap">
          <button
            type="button"
            className="top__me"
            aria-haspopup="menu"
            aria-expanded={open === 'profile'}
            onClick={() => toggle('profile')}
          >
            <span className="top__ava" aria-hidden="true">{[...me.name][0] ?? '?'}</span>
            <span className="top__who">
              <strong>{me.name}</strong>
              <span>{me.roleLabel}</span>
            </span>
            <Icon name="chevron" size={12} />
          </button>
          <nav ref={mePop} className={open === 'profile' ? 'pop pop--me' : 'pop pop--me pop--closed'} aria-label={t.profileTitle}>
            <div className="pop__who">
              <strong>{me.name}</strong>
              <span className="pop__mono">{me.email}</span>
            </div>
            {profileMenu.map((m) => (
              <a key={m.href} href={href(m.href)} className="pop__item">
                {m.icon && <Icon name={m.icon} />}
                {m.label}
              </a>
            ))}
            {tasks.length > 0 && (
              // 메뉴를 닫고 검색 칸의 업무 목록을 연다 — 화면을 옮기지 않으므로 링크가 아니라 버튼
              <button
                type="button"
                className="pop__item"
                onClick={() => { setOpen(null); window.dispatchEvent(new Event(TASK_GUIDE_EVENT)) }}
              >
                <Icon name="search" />
                {t.taskGuide}
              </button>
            )}
            <a href={href('/password')} className="pop__item">
              <Icon name="password" />
              {t.password}
            </a>
            <hr />
            <button type="button" className="pop__item" onClick={() => leaveThen(() => { void logout() })}>
              <Icon name="logout" />
              {t.logout}
            </button>
          </nav>
        </div>
      </div>
    </header>
  )
}
