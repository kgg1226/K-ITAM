import type { Slot } from '@/core/slots'
import { canManageNetworkMap } from '@/core/domain/auth/policy'

// 층 3 — 여러 원장을 모아 본다(자산 지도). 대시보드 "최근 변경" 조각(04-architecture, 단계 U-7b)과
// 네트워크 구성도(03-flows 27, 03-decisions 13-253, 리뷰 R-191 — 사이드바 자산 아래 단독 줄, 최고 관리자만)다.
export const slot: Slot = {
  id: 'asset-map',
  // 네트워크 구성도는 운영 기능. 대시보드 "최근 변경" 조각은 자산 원장의 것이라 기본(아래 줄에서 바꿈)
  feature: 'network-map',
  layer: 3,
  navs: [
    { label: '네트워크 구성도', href: '/network-map', order: 15, can: canManageNetworkMap, icon: 'network' },
  ],
  panels: [
    { place: 'dashboard.soon', order: 20, feature: 'asset', load: () => import('./pages/recent-changes') },
  ],
}
