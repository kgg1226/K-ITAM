'use client'

import { useRouter } from 'next/navigation'
import { SoftwareForm } from './software-form'

/**
 * 소프트웨어 등록 폼 — 목록 머리의 주 버튼("소프트웨어 추가", `?new=1` 링크)을 누르면 머리 아래에 열린다(03-decisions S-2,
 * step-U U-12a). 저장하거나 닫으면 `closeHref`(거르기 조건을 그대로 든 목록 주소)로 돌아간다.
 * 기본 플랜의 좌석당 단가 칸은 `showPrice`(공개 범위 `software.planPrice`)일 때만(03-decisions 13-123, 리뷰 R-38).
 */
export function SoftwareNew({ closeHref, showPrice }: { closeHref: string; showPrice: boolean }) {
  const router = useRouter()
  return (
    <div className="software__new">
      <SoftwareForm showPrice={showPrice} onDone={() => router.push(closeHref)} />
    </div>
  )
}
