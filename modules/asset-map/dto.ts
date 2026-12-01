// 자산 지도 모듈이 주고받는 값. 지금은 대시보드 "최근 변경" 하나다(단계 U-7b, 04-architecture).
import type { PersonSubParts } from '@/modules/directory/reads'

/** 대시보드 "최근 변경" 한 줄 — 수행자를 보이지 않으므로 계정 id 도 사람 id 도 보내지 않는다(03-decisions 13-51 — 링크할 수행자 이름이 없다) */
export type RecentChangeDto = {
  id: string
  kind: 'ASSIGN' | 'RETURN' | 'LOST_REPORT' | 'SEAT_ASSIGN' | 'SEAT_RELEASE'
  target: string
  /** 누르면 갈 곳(언어 경로 없이) — 자산 상세 · 소프트웨어 상세 */
  href: string | null
  /** 사용자 이름 — 숨김이면 없음, 사람이 없으면 null */
  user?: string | null
  /** 사용자의 "조직 · 직책" — 이름이 하나 보이는 줄에서 같은 이름의 사람이 둘 이상일 때만(리뷰 R-57). 묶은 줄("n명")에는 없다 */
  userSub?: PersonSubParts
  /** 묶은 할당의 사람 수. 1 이면 묶지 않은 줄 */
  count: number
  /** "10분 전" · "어제" */
  when: string
}
