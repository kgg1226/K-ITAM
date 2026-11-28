import Link from 'next/link'

/**
 * 목록 위 요약 카드 하나(03-decisions ⑩ S-3 — 소프트웨어 · 계정 · 로그인 이력, 정본 Ex03 · Ex04 · Ex11).
 * **누르면 해당 항목만 조회한다** — 카드 전체가 링크다. 갈 곳이 없으면(`href` 없음) 링크 없이 그린다.
 *
 * 숫자는 그 화면의 필터 버튼과 **같은 줄 · 같은 권한**으로 센 값만 받는다 — 카드와 버튼의 숫자가 갈리면 어느 쪽도 믿지 못한다.
 * 숨김 정보(정보 공개 범위)로 센 카드는 화면이 아예 그리지 않는다 — 건수로 숨긴 값을 알아내지 못하게.
 *
 * `tone` 은 의미색이다(design-system "의미색") — 할 일이 쌓인 카드만 칠한다. 0 이면 칠하지 않는다(화면이 고른다).
 */
export function SummaryCard({ label, value, unit, sub, tone = null, href, current = false }: {
  label: string
  /** 큰 숫자 — 금액이면 이미 꼴을 맞춘 글자(`won`) */
  value: string | number
  /** 숫자 뒤 작은 글자 — "/ 248석" */
  unit?: string
  /** 숫자 아래 한 줄 — 무엇을 세는지 또는 견줄 값 */
  sub?: string
  tone?: 'danger' | 'warn' | null
  href?: string
  /** 지금 이 카드의 조건으로 거른 목록인가 — 고른 필터 버튼과 같다 */
  current?: boolean
}) {
  const body = (
    <>
      <span className="summary-card__label">{label}</span>
      <span className="summary-card__value">
        <strong className="summary-card__num">{value}</strong>
        {unit && <span className="summary-card__unit">{unit}</span>}
      </span>
      {sub && <span className="summary-card__sub">{sub}</span>}
    </>
  )
  const cls = `summary-card${tone ? ` summary-card--${tone}` : ''}`
  return href ? (
    <Link className={cls} href={href} aria-current={current ? 'true' : undefined}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  )
}

/** 카드 줄 — 화면 폭에 맞춰 3 · 4장이 한 줄, 좁으면 두 줄 · 한 줄로 접힌다. */
export function SummaryCards({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <section className="summary-cards" aria-label={label}>
      {children}
    </section>
  )
}
