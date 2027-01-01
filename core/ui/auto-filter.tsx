'use client'

import { useEffect, useRef, type ReactNode } from 'react'
import { isSendEnter } from './enter-key'
import { leaveBlocked, leaveThen } from './leave-guard'

/**
 * 즉시 반영되는 거르기 폼(03-decisions S-1 — "적용" 버튼 없음). 고르기 · 체크 칸을 바꾸면 곧바로 보내고,
 * 검색 칸은 Enter 로 보낸다. 체크 펼침 목록(`CheckMenu`)은 닫을 때 보낸다. GET 폼이라 주소가 곧 거르기 조건이다 — 새로 고쳐도 · 링크로 나눠도 같은 목록이 나온다.
 */
export function AutoFilter({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  const form = useRef<HTMLFormElement>(null)
  /**
   * `data-commit` 칸(날짜 칸의 `commitOnLeave`, 리뷰 R-63 마)은 **브라우저의 `change`** — 값이 바뀌고 칸을 벗어날 때(Tab · 다른 곳
   * 누르기), 또는 Enter — 에서 보낸다. React 의 `onChange` 는 칠 때마다 오는 `input` 이라 쓰지 않는다. 읽을 수 없는 날짜(칸이 틀림)는
   * 보내지 않는다 — 칸에 글자가 남아 고칠 수 있다.
   */
  useEffect(() => {
    const el = form.current
    if (!el) return
    const commit = (e: Event) => {
      const t = e.target as HTMLInputElement
      if (!t.matches?.('[data-commit]') || !t.checkValidity()) return
      el.requestSubmit()
    }
    el.addEventListener('change', commit)
    return () => el.removeEventListener('change', commit)
  }, [])
  return (
    <form
      ref={form}
      method="get"
      className={className ? `auto-filter ${className}` : 'auto-filter'}
      aria-label={label}
      onSubmit={(e) => {
        // 입력 중인 상자가 열린 목록(임직원 추가 등) — 필터를 바꾸면 상자가 닫히므로 먼저 묻는다(rulebook 04-ui "저장하지 않은 입력")
        if (!leaveBlocked()) return
        e.preventDefault()
        const f = e.currentTarget
        leaveThen(() => f.submit())
      }}
      onChange={(e) => {
        const t = e.target as unknown as HTMLInputElement
        // 글자 칸(검색 · 날짜)은 칠 때마다 보내지 않는다 — Enter 로 보낸다
        if (t.type === 'text' || t.type === 'search') return
        // 체크 펼침 목록(R-36)은 닫을 때 한 번 보낸다 — 체크마다 보내면 목록이 닫혀 여럿을 고를 수 없다
        if (t.closest?.('[data-defer-submit]')) return
        e.currentTarget.requestSubmit()
      }}
      onKeyDown={(e) => {
        // 글자 칸이 여럿이면 브라우저가 Enter 로 폼을 보내지 않는다(제출 단추가 없을 때) — 직접 보낸다.
        // 한글 조합 중의 Enter 는 글자 확정이라 보내지 않는다(isSendEnter)
        const t = e.target as unknown as HTMLInputElement
        // 검색형 사람 선택 칸(13-362)의 검색 입력은 Enter 가 후보 고르기다 — 폼을 보내지 않는다(닫을 때 한 번 보낸다)
        if (t.closest?.('[data-defer-submit]')) return
        if (isSendEnter(e) && (t.type === 'text' || t.type === 'search')) {
          e.preventDefault()
          // `data-commit` 칸은 Enter 에도 브라우저가 `change` 를 낸다 — 위 `commit` 이 보내므로 여기서 또 보내지 않는다(두 번 이동)
          if (t.matches?.('[data-commit]')) return
          e.currentTarget.requestSubmit()
        }
      }}
    >
      {children}
    </form>
  )
}
