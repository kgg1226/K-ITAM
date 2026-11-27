import Link from 'next/link'
import { countText } from '@/core/domain/money-view'
import { common } from '@/core/locales/ko'
import { pageNumbers, type PageRange } from '@/core/domain/page-range'

/**
 * **쪽 이동 하나**(03-decisions ⑩ S-5, step-U U-12c) — "24건 중 1–8" 과 "이전 1 2 3 다음"(시안 Ex02).
 * 링크라서 스크립트 없이도 동작하고, 다른 거르기 조건(`keep`)은 그대로 들고 간다. 1쪽은 `page` 를 빼 주소를 짧게 둔다.
 * 쪽이 하나뿐이면 번호 줄을 그리지 않고 건수만 보인다. 셈은 `core/domain/page-range.ts` 하나다.
 */
export function Pager({ path, range, total, keep }: {
  /** 화면 주소(`/ko/assets` 처럼 언어 포함) */
  path: string
  range: PageRange
  total: number
  /** 그대로 들고 갈 거르기 조건 */
  keep: Record<string, string | undefined>
}) {
  const href = (p: number) => {
    const q = new URLSearchParams()
    for (const [k, v] of Object.entries(keep)) if (k !== 'page' && v) q.set(k, v)
    if (p > 1) q.set('page', String(p))
    const s = q.toString()
    return s ? `${path}?${s}` : path
  }
  const { page, pages } = range
  return (
    <div className="pager">
      <p className="pager__sum">{common.pageSummary(countText(total), range.from, range.to)}</p>
      {pages > 1 && (
        <nav className="pager__nav" aria-label={common.pagerLabel}>
          {page > 1
            ? <Link className="pager__btn" href={href(page - 1)} rel="prev">{common.pagePrev}</Link>
            : <span className="pager__btn" aria-disabled="true">{common.pagePrev}</span>}
          {pageNumbers(page, pages).map((n, i) =>
            n === null
              ? <span key={`gap-${i}`} className="pager__gap" aria-hidden="true">…</span>
              : (
                <Link
                  key={n} href={href(n)} className={n === page ? 'pager__btn pager__btn--on' : 'pager__btn'}
                  aria-current={n === page ? 'page' : undefined} aria-label={common.pageN(n)}
                >
                  {n}
                </Link>
              ))}
          {page < pages
            ? <Link className="pager__btn" href={href(page + 1)} rel="next">{common.pageNext}</Link>
            : <span className="pager__btn" aria-disabled="true">{common.pageNext}</span>}
        </nav>
      )}
    </div>
  )
}
