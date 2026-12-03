import Link from 'next/link'
import { contractRenewHref } from '@/core/ui/links'
import { ko } from '../locales/ko'

/**
 * "갱신" 링크(03-decisions 13-166, screens 계약 "갱신 · 연도별 비용", 리뷰 R-72) — 앞 계약 값을 채운 등록 화면 `/contracts/new?renewFrom=<id>` 로 간다.
 * 줄마다 같은 글자라 **이름에 그 계약 이름을 잇는다**(`aria-labelledby` — 링크 자신 + 줄의 이름 칸). 주소가 다른 링크가 같은 이름을 갖지 않게.
 * 그리는 쪽이 비용 수정 권한 · 갱신이 되는 계약(일회성 · 해지 아님)을 본다.
 */
export function RenewLink({ locale, contractId, id, nameId, className = 'renew-link' }: {
  locale: string
  contractId: string
  /** 이 링크의 id — 한 화면에서 겹치지 않게 자리마다 앞말을 붙인다 */
  id: string
  /** 그 줄에서 계약 이름을 담은 요소의 id */
  nameId: string
  className?: string
}) {
  return (
    <Link id={id} className={className} href={contractRenewHref(locale, contractId)} aria-labelledby={`${id} ${nameId}`}>
      {ko.renew}
    </Link>
  )
}
