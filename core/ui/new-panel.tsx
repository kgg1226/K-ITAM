import Link from 'next/link'
import type { ReactNode } from 'react'

/**
 * **머리 주 단추가 여는 추가 칸**(2026-12-01, 03-decisions 13-119, 리뷰 R-47) — 늘 열려 있던 추가 폼(임직원 추가 · 속성 추가)을 머리의 주 단추로 접고,
 * 누르면 `?new=1` 로 머리 바로 아래에 이 칸을 연다. 계정 할당 칸(13-47) · 소프트웨어 추가와 같은 방식이다.
 *
 * **권한은 부르는 쪽이 가른다** — 주 단추와 이 칸을 같은 권한 판정 함수로 그린다. 권한 없이 `?new=1` 을 열면 부르는 쪽이 이 칸을 그리지 않는다.
 * 닫기(×)는 `closeHref`(`new` 를 뺀 주소)로 간다.
 */
export function NewPanel({ id, title, closeHref, closeLabel, children }: {
  /** 제목 칸의 id 앞머리 — 한 화면에 하나 */
  id: string
  title: string
  closeHref: string
  /** 닫기 단추의 이름 — "임직원 추가 닫기" */
  closeLabel: string
  children: ReactNode
}) {
  return (
    <section className="new-panel" aria-labelledby={`${id}-title`}>
      <div className="new-panel__head">
        <h2 id={`${id}-title`}>{title}</h2>
        <Link className="icon-btn" href={closeHref} scroll={false} data-leave-ok aria-label={closeLabel}>×</Link>
      </div>
      {children}
    </section>
  )
}
