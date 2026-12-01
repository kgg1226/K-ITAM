import Link from 'next/link'
import { orgHref } from './links'

/**
 * 사람 이름 옆 보조 글 "조직 · 직책"(03-decisions 13-99 · 리뷰 R-54, rulebook 04-ui "사람 이름 옆 보조 글"). 비면 있는 것만, 둘 다
 * 없으면 그리지 않는다. 조직 이름은 조직 화면 링크(`orgId` · `locale` 이 있을 때). 같은 이름인지는 서버가 판정해 넘긴다 — 이 조각은
 * 받은 글만 그린다. 고르기 칸의 줄처럼 링크를 둘 수 없는 자리는 `personOptionLabel`(core/domain/person-sub.ts)을 쓴다.
 */
export function PersonSub({ orgId, orgName, title, locale }: {
  orgId?: string | null
  orgName?: string | null
  title?: string | null
  locale?: string
}) {
  const org = orgName?.trim() ?? ''
  const t = title?.trim() ?? ''
  if (!org && !t) return null
  return (
    <span className="person-sub">
      {org && (orgId && locale ? <Link href={orgHref(locale, orgId)}>{org}</Link> : org)}
      {org && t && ' · '}
      {t}
    </span>
  )
}
