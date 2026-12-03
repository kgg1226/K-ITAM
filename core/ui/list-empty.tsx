import Link from 'next/link'
import { common } from '@/core/locales/ko'

/**
 * 목록의 빈 화면(rulebook 04-ui "빈 화면에 무엇을 하면 되는지 적는다", 리뷰 R-66 다).
 *
 * **거르기가 걸려 0건**이면 "조건에 맞는 기록이 없습니다." 와 거르기 풀기 링크 — 아직 기록이 없다고 말하지 않는다.
 * **기록이 하나도 없을 때**만 화면마다의 문구(`empty`)다. 어느 쪽인지는 부르는 화면이 안다(거르기 · 전체 건수).
 *
 * `role="status"` — 거르기를 바꿔 목록이 비면 화면 읽기 프로그램이 다음 쉼에 읽는다(Modern Web Guidance `accessibility`
 * "Live Regions" — 검색 결과는 `polite`). 급한 일이 아니라 `alert` 가 아니다.
 */
export function ListEmpty(props: {
  /** 거르기가 걸려 0건인가. 아니면 기록이 하나도 없다 */
  filtered: boolean
  /** 기록이 하나도 없을 때의 말 */
  empty: string
  /** 거르기를 다 푼 주소 */
  resetHref: string
  /** 거른 0건의 말 — 기본은 "조건에 맞는 기록이 없습니다." */
  filteredText?: string
  className?: string
}) {
  const { filtered, empty, resetHref, filteredText = common.filterEmpty, className = 'empty' } = props
  return (
    <p className={className} role="status">
      {filtered ? <>{filteredText} <Link href={resetHref}>{common.filterReset}</Link></> : empty}
    </p>
  )
}
