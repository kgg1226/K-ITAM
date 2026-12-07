import type { Slot } from '@/core/slots'
import { canSeeCost, canSeeField } from '@/core/domain/auth/policy'
import { fields } from './visibility'

// 층 2 — 아래 원장(lifecycle·account)을 읽어 판단한다.
// 소프트웨어 현황 화면은 좌석과 비용을 함께 보여주는 조합 화면이므로 이 모듈이 소유한다.
export const slot: Slot = {
  id: 'cost',
  layer: 2,
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  // 화면을 만든 것만 켠다. 없는 화면의 메뉴를 먼저 넣으면 깨진 링크가 된다.
  // 대시보드 비용 카드 · 자산 상세 구매 정보 · 조직 비용(04-architecture "화면 조각", 단계 U-7). 비용 카드는 `cost` 조회 권한도
  // 그 카드의 공개 설정도 없으면 조각을 부르지 않는다 — 요청 자체가 나가지 않는다(05-questions X-1).
  // 구매 정보는 그 자산의 관리 책임자 열을 따르므로(07-permissions) 조각 안에서 자산을 읽은 뒤 판정한다.
  panels: [
    // 카드 줄(03-decisions 13-102) — 하드웨어 자산(lifecycle, 10) 뒤에 비용 카드 셋. 갱신 카드는 조각 안에서 `cost` 조회를 다시 본다
    { place: 'dashboard.cards', order: 20, can: (ctx) => canSeeField(ctx, fields.dashSoftware), load: () => import('./pages/dash-cards') },
    { place: 'dashboard.main', order: 10, can: (ctx) => canSeeField(ctx, fields.dashSoftware), load: () => import('./pages/dash-software') },
    { place: 'dashboard.main', order: 20, can: (ctx) => canSeeField(ctx, fields.dashHardware), load: () => import('./pages/dash-hardware') },
    { place: 'asset.detail', order: 10, load: () => import('./pages/asset-purchase') },
    { place: 'org.summary', order: 10, can: (ctx) => canSeeField(ctx, fields.dashSoftware), load: () => import('./pages/org-costs') },
    // 퇴사 정리 상자의 해제할 계정(03-decisions 13-179 · 리뷰 R-94) — 회수할 자산(lifecycle, 10)과 맡은 것(account, 20) 사이. 줄마다 월 비용을
    // 붙이려고 금액을 가진 이 모듈이 그린다. 줄은 누구에게나(account 의 판정 그대로), 금액만 `cost.amount` 가 보일 때 — 조각 안에서 가린다
    { place: 'person.leave', order: 15, load: () => import('./pages/leave-accounts') },
  ],
  navs: [
    // 소프트웨어 현황은 전사 공개다 — 비용 열만 빠진다(07-permissions).
    { label: '소프트웨어', href: '/software', order: 20, icon: 'software' },
    // 계약은 비용의 원천이라 비용 화면의 탭으로 둔다(rulebook 04-ui).
    { label: '계약', href: '/contracts', order: 30.1, can: canSeeCost, group: '/costs' },
    { label: '비용·계약', href: '/costs', order: 30, can: canSeeCost, tab: '월별 비용', icon: 'cost' },
  ],
}
