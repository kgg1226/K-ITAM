import type { ReactNode } from 'react'
import { MoreMenu, type MoreItem } from './more-menu'

/**
 * **화면 머리 하나**(03-decisions S-2 2안, step-U U-12a) — 왼쪽에 제목 · 설명, 오른쪽에 **주 버튼 1개 + 더 보기(⋯)**.
 * 모든 화면이 이 조각으로 머리를 그린다(완료 조건 3-1 — `tests/arch/day.test.ts` 옆의 머리 가드가 `<h1>` 을 이 파일에만 둔다).
 *
 * - `primary` — 주 버튼 하나. 권한이 없으면 넘기지 않는다(없는 단추를 그리지 않는다).
 * - `more` — 주 버튼 밖의 일. 비었으면 ⋯ 를 그리지 않는다.
 * - `count` — 제목 옆 건수(알림함의 안 읽음 수처럼).
 * - `children` — 설명 아래에 붙는 것(사용 안내 열기 같은 것).
 */
export function PageHead({
  title, count, desc, primary, more, children,
}: {
  title: ReactNode
  count?: number
  desc?: ReactNode
  primary?: ReactNode
  more?: MoreItem[]
  children?: ReactNode
}) {
  const hasMore = (more?.length ?? 0) > 0
  return (
    <header className="page-head">
      <div className="page-head__text">
        <h1>
          {title}
          {count !== undefined && <span className="count">{count}</span>}
        </h1>
        {desc && <p>{desc}</p>}
        {children}
      </div>
      {(primary || hasMore) && (
        <div className="page-head__actions">
          {primary}
          {hasMore && <MoreMenu items={more!} />}
        </div>
      )}
    </header>
  )
}
