import Link from 'next/link'
import { Pager } from '@/core/ui/pager'
import type { PageRange } from '@/core/domain/page-range'
import type { QueryKeep } from '@/core/domain/multi-filter'

/**
 * 하드웨어 상세의 "계산 제외 n대" 펼침(screens "재무 상세" 하드웨어 줄, 03-decisions 13-199 ② · 13-363). 처음에는 숫자만 있고, 누르면
 * 주소에 `excluded=1` 이 붙어 **표 아래 그 자리에서** 한 쪽 50건을 펼친다(13-363 ② · ④ — 뒤로 가기로 돌아와도 같은 쪽이 펼쳐진 채다).
 * 목록 아래 자산 목록과 같은 쪽 표시 · 쪽 이동(③). 줄의 이름을 누르면 자산 상세로 간다. 펼침 상태는 링크의 `aria-expanded` 로 알린다.
 * 줄은 서버가 숫자와 같은 함수로 만든 것 그대로다(모든 쪽의 줄 수 합 = n).
 */
export function ExcludedList({ button, why, rows, range, total, path, keep, toggleHref }: {
  button: string
  why: string
  rows: { id: string; name: string; missing: string; href: string }[]
  /** 펼친 쪽의 범위 — null 이면 접힌 상태 */
  range: PageRange | null
  total: number
  /** 쪽 이동 주소(언어 포함) */
  path: string
  /** 쪽을 넘길 때 그대로 들고 갈 조건 — 대분류 · 펼침 */
  keep: QueryKeep
  /** 누르면 펼침 · 접힘이 바뀌는 주소 */
  toggleHref: string
}) {
  const open = range !== null
  return (
    <div className="fin-page__excluded">
      <p className="fin-page__note">
        <Link className="fin-page__excluded-btn" href={toggleHref} scroll={false} aria-expanded={open} aria-controls="fin-excluded-list">
          {button}
        </Link> — {why}
      </p>
      {open && (
        <div id="fin-excluded-list">
          <ul className="fin-page__excluded-list">
            {rows.map((r) => (
              <li key={r.id}>
                <Link href={r.href}>{r.name}</Link>
                <span className="fin-page__muted">{r.missing}</span>
              </li>
            ))}
          </ul>
          <Pager path={path} range={range} total={total} keep={keep} />
        </div>
      )}
    </div>
  )
}
