'use client'

import type { ReactNode } from 'react'
import { isSendEnter } from './enter-key'

/**
 * 즉시 반영되는 거르기 폼(03-decisions S-1 — "적용" 버튼 없음). 고르기 · 체크 칸을 바꾸면 곧바로 보내고,
 * 검색 칸은 Enter 로 보낸다. 체크 펼침 목록(`CheckMenu`)은 닫을 때 보낸다. GET 폼이라 주소가 곧 거르기 조건이다 — 새로 고쳐도 · 링크로 나눠도 같은 목록이 나온다.
 */
export function AutoFilter({ className, label, children }: { className?: string; label: string; children: ReactNode }) {
  return (
    <form
      method="get"
      className={className ? `auto-filter ${className}` : 'auto-filter'}
      aria-label={label}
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
        if (isSendEnter(e) && (t.type === 'text' || t.type === 'search')) {
          e.preventDefault()
          e.currentTarget.requestSubmit()
        }
      }}
    >
      {children}
    </form>
  )
}
