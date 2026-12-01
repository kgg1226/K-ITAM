import Link from 'next/link'
import type { ReactNode } from 'react'

/**
 * **요약 띠**(2026-12-01, 03-decisions 13-63 · 13-117, 리뷰 R-47) — 표 위 한 줄. 예전 요약 카드 여러 장(S-3)과 화면마다 손으로 만든
 * 숫자 상자(지원 종료 · 비용·계약)를 대신한다. 테두리 없이 `--hover` 바탕에 "이름 숫자" 를 ` · ` 로 잇고, 넘치면 줄바꿈한다(design-system "요약 띠").
 *
 * - **누르면 그 항목만 조회한다** — `href` 가 있으면 항목 전체가 링크, 지금 그 조건으로 거른 목록이면 `current`(필터 버튼과 같다).
 * - 숫자는 그 화면의 필터 버튼과 **같은 줄 · 같은 권한**으로 센 값만 받는다. **필터 버튼과 같은 숫자 · 같은 기준인 항목은 그리지 않는다**(13-117) —
 *   부르는 쪽이 빼고, 띠에 남는 것은 기준이 다른 숫자(합계 · 금액 · 최근 7일)다.
 * - 숨김 정보(정보 공개 범위)로 센 항목은 화면이 아예 넘기지 않는다 — 건수로 숨긴 값을 알아내지 못하게.
 * - `tone` 은 의미색 — 할 일이 쌓인 항목만, 글자만 칠한다. 0 이면 칠하지 않는다(화면이 고른다). 색만으로 뜻을 전하지 않는다 — 이름이 말한다.
 */
export function SummaryBand({ label, children }: { label: string; children: ReactNode }) {
  return (
    <section className="summary-band" aria-label={label}>
      <ul className="summary-band__list">{children}</ul>
    </section>
  )
}

/** 띠의 항목 하나 — 이름 · 숫자(굵게, 고정폭) · 단위 · 보조 글 */
export function SummaryItem({ label, value, unit, sub, tone = null, href, current = false }: {
  label: string
  /** 숫자 — 금액이면 이미 꼴을 맞춘 글자(`won`) */
  value: string | number
  /** 숫자 뒤 작은 글자 — "/ 248석" */
  unit?: string
  /** 숫자 뒤 괄호 안 한마디 — 무엇을 세는지 또는 견줄 값 */
  sub?: string
  tone?: 'danger' | 'warn' | null
  href?: string
  /** 지금 이 항목의 조건으로 거른 목록인가 — 고른 필터 버튼과 같다 */
  current?: boolean
}) {
  const body = (
    <>
      <span className="summary-band__label">{label}</span>{' '}
      <strong className="summary-band__num">{value}</strong>
      {unit && <span className="summary-band__unit"> {unit}</span>}
      {sub && <span className="summary-band__sub"> ({sub})</span>}
    </>
  )
  return (
    <li className={tone ? `summary-band__item summary-band__item--${tone}` : 'summary-band__item'}>
      {href ? (
        <Link className="summary-band__link" href={href} aria-current={current ? 'true' : undefined}>{body}</Link>
      ) : body}
    </li>
  )
}
