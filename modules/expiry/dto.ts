/** 만료 알림이 하루치로 모아 보는 것. 종류마다 할 일이 다르므로 섞지 않는다. */
export type ExpiryDigestDto = {
  /** 'YYYY-MM-DD' — 어느 날 기준인지. */
  on: string
  warranty: ExpiryItemDto[]
  renewal: ExpiryItemDto[]
  /** 퇴사자가 아직 들고 있는 계정. 날짜가 없어 days 가 null 이다. */
  reclaim: ExpiryItemDto[]
  /** 보안 지원이 끝난 OS 가 깔린 자산. 판정 보류는 빼고 업그레이드·교체만 온다. */
  eol: ExpiryItemDto[]
  /** 넷을 합친 건수. 0 이면 알림을 만들지 않는다. */
  total: number
}

export type ExpiryItemDto = {
  /** 누르면 갈 곳. 자산 id · 계약 id · 계정 id */
  id: string
  label: string
  /** 'YYYY-MM-DD'. 날짜가 없는 항목은 null. */
  on: string | null
  /** 남은 날. 음수면 지났다. */
  days: number | null
}

/** 대시보드 "곧 만료" 한 줄 — 보증이나 계약(screens.md "대시보드", 단계 U-7b) */
export type DueSoonDto = {
  /** LOAN — 보조저장매체 반납 예정(03-flows 28, 리뷰 R-193) */
  /** CARRY — 반출 기기 반입 예정(03-flows 29, 리뷰 R-194) */
  /** DOMAIN · CERT — 도메인 · 인증서 만료(03-flows 33, 리뷰 R-237). 대상은 자산 이름 */
  /** EXTERNAL — 외부 인력 종료 예정(03-flows 39, 리뷰 R-254). id 는 임직원 id, 대상은 "이름 · 소속 업체" */
  kind: 'WARRANTY' | 'CONTRACT' | 'LOAN' | 'CARRY' | 'DOMAIN' | 'CERT' | 'EXTERNAL'
  /** 자산 id · 계약 id · 임직원 id — 누르면 그 상세로 */
  id: string
  label: string
  /** 'YYYY-MM-DD' */
  on: string
  /** 남은 날. 음수면 지났다 */
  days: number
  /** 도메인 줄만 — 자동 갱신 켜짐(무채색 태그, 줄은 빼지 않음) */
  autoRenew?: boolean
}
