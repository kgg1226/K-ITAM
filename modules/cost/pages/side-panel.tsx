'use client'

import Link from 'next/link'
import { useEffect, useRef, type ReactNode } from 'react'

/**
 * 소프트웨어 상세 계정 탭의 **오른쪽 영역**(screens "소프트웨어 상세 — 계정 탭", 03-decisions 13-64, 리뷰 R-37) — "계정 할당" ·
 * "플랜 추가" · 플랜 수정 · 삭제 칸이 여기에 열린다. 여닫는 것은 주소(`?do=`)이고 이 조각은 **초점**만 맡는다.
 *
 * - **열리면 초점을 제목으로 옮긴다.** 단추(링크)를 눌러도 화면이 새로 열리지 않아, 그대로 두면 키보드 · 화면 읽기 프로그램을 쓰는
 *   사람은 칸이 열린 것을 알 수 없고 본문을 지나 한참 Tab 해야 닿는다. 제목은 Tab 순서에 넣지 않는다(`tabIndex={-1}`).
 * - **닫히면 연 단추로 초점을 돌려준다**(`returnTo`). 닫기 · 저장 단추는 영역과 함께 사라지므로 그대로 두면 초점이 문서 맨 앞으로 간다.
 *   연 단추가 없어졌으면(플랜을 지운 뒤 그 줄의 ⋯) `fallback` 으로 간다.
 * - 모달이 아니다 — 본문을 가리지 않고 초점을 가두지 않는다. 옆의 표를 보면서 채우는 칸이다.
 *
 * (Modern Web Guidance "accessibility" — Manage focus correctly to and from updated content, WCAG 2.4.3)
 */
export function SidePanel({ kind, label, title, closeHref, closeLabel, returnTo, fallback, children }: {
  /** 열린 칸 — 바뀌면(할당 → 플랜 추가) 초점을 새 제목으로 다시 옮긴다 */
  kind: string
  label: string
  title: string
  closeHref: string
  closeLabel: string
  /** 닫힌 뒤 초점을 받을 곳(CSS 선택자) — 이 칸을 연 단추 */
  returnTo: string
  /** `returnTo` 가 화면에 없을 때 */
  fallback: string
  children: ReactNode
}) {
  const head = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    head.current?.focus()
    return () => {
      (document.querySelector<HTMLElement>(returnTo) ?? document.querySelector<HTMLElement>(fallback))?.focus()
    }
  }, [kind, returnTo, fallback])

  return (
    <aside id="sw-side" className="software__panel" aria-label={label}>
      <div className="software__panel-head">
        <h2 ref={head} tabIndex={-1}>{title}</h2>
        <Link className="icon-btn" href={closeHref} scroll={false} aria-label={closeLabel}>×</Link>
      </div>
      {children}
    </aside>
  )
}
