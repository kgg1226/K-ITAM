import type { ReactNode } from 'react'
import type { QueryKeep } from '@/core/domain/multi-filter'
import { common } from '@/core/locales/ko'
import { AutoFilter } from './auto-filter'
import { HiddenKeep } from './status-filter'

/**
 * **필터 줄**(2026-12-01, 03-decisions 13-63 · 13-118, 리뷰 R-47) — 필터 버튼 · 고르기 칸 · 검색을 **테두리 없는 한 줄**에 둔다.
 * 예전의 "필터 버튼 줄 + 테두리 있는 거르기 상자" 를 대신한다. 넘치면 다음 줄로 흐른다(design-system "필터 줄").
 *
 * - `buttons` — 필터 버튼 줄(`StatusFilter`). 접지 않는다(0건 ⋯ 접기는 그 조각이 13-2 대로 한다).
 * - `children` — 고르기 칸 · 체크. **720px 아래에서만** "거르기 n" 단추(`<details>`/`<summary>`) 하나로 접는다. 넓은 화면에서는
 *   단추가 없고 칸이 늘 보인다(`::details-content` 를 펼친 채로 — 그 선택자를 모르는 브라우저는 넓은 화면에서도 단추로 연다).
 * - `picked` — 기본값과 다르게 고른 칸의 수(화면이 센다). 단추 글에 붙이고, 1 이상이면 **처음부터 펼친다** — 걸린 조건이 숨지 않게.
 * - `search` — **접지 않는 칸** — 검색 칸, 또는 그 화면의 주 고르기 칸(속성 정의의 분류 — 고르지 않으면 표가 없다). 좁은 화면에서도 보인다.
 * - `keep` — 같은 화면의 다른 조건(고른 필터 버튼 · 쪽 크기)을 들고 가는 숨은 칸.
 *
 * 폼은 거르기 폼(`AutoFilter`) 그대로다 — "적용" · "조회" 단추 없이 고르면 곧바로, 글자 칸은 Enter(S-1).
 */
export function FilterBar({ label, buttons, keep, search, picked = 0, end, children }: {
  /** 화면 읽기 프로그램이 읽을 폼 이름 */
  label: string
  buttons?: ReactNode
  keep?: QueryKeep
  search?: ReactNode
  picked?: number
  /** 줄 오른쪽 끝의 회색 한 줄(예: 계약 목록 "연결할 계약 없음 · 계정 n개", 리뷰 R-288) */
  end?: ReactNode
  children?: ReactNode
}) {
  const hasForm = Boolean(children) || Boolean(search)
  return (
    <div className="filter-bar">
      {buttons}
      {hasForm && (
        <AutoFilter className="filter-bar__form" label={label}>
          {keep && <HiddenKeep keep={keep} />}
          {children && (
            <details className="filter-fold" open={picked > 0}>
              <summary className="filter-fold__toggle">
                {common.filterFold}
                {picked > 0 && (
                  <>
                    <span className="filter-fold__n num" aria-hidden="true">{picked}</span>
                    <span className="sr-only">{common.filterFoldPicked(picked)}</span>
                  </>
                )}
              </summary>
              <div className="filter-fold__body">{children}</div>
            </details>
          )}
          {search}
        </AutoFilter>
      )}
      {end && <div className="filter-bar__end">{end}</div>}
    </div>
  )
}

/**
 * **기간 오류 한 줄**(03-decisions 13-229 · 13-425, 리뷰 R-382) — 필터 줄의 날짜 칸 바로 아래, 시작 칸의 왼쪽 끝에 맞춘 붉은 글자 12px.
 * 기간 칸이 있는 화면(월별 비용 · 폐기 목록 · 변경 이력 · 개인정보 접속기록)이 같은 조각을 쓴다. `FilterBar` 의 칸 묶음 안에 둔다.
 * 판정은 `core/domain/day.ts` 의 `periodProblem`, 문구는 `common.periodProblemText`. 종료 칸에 `aria-describedby={id}` 와 `invalid` 를 함께 단다.
 * 줄이 보여도 필터 줄의 버튼 위치는 그대로다(design-system "필터 줄" — 칸 묶음 높이에 넣지 않는다)
 */
export function PeriodError({ id, problem, month = false }: { id: string; problem: 'reversed' | 'tooLong'; month?: boolean }) {
  return <p className="period-error" id={id} role="alert">{common.periodProblemText(problem, month)}</p>
}
