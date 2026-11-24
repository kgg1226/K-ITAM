import type { Slot } from '@/core/slots'
import { canSeeCost } from '@/core/domain/auth/policy'
import { fields } from './visibility'

// 층 2 — 아래 원장(lifecycle·account)을 읽어 판단한다.
// 소프트웨어 현황 화면은 좌석과 비용을 함께 보여주는 조합 화면이므로 이 모듈이 소유한다.
export const slot: Slot = {
  id: 'cost',
  layer: 2,
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  // 화면을 만든 것만 켠다. 없는 화면의 메뉴를 먼저 넣으면 깨진 링크가 된다.
  navs: [
    // 소프트웨어 현황은 전사 공개다 — 비용 열만 빠진다(07-permissions).
    { label: '소프트웨어', href: '/software', order: 20, icon: 'software' },
    // 계약은 비용의 원천이라 비용 화면의 탭으로 둔다(rulebook 04-ui).
    { label: '계약', href: '/contracts', order: 30.1, can: canSeeCost, group: '/costs' },
    { label: '비용·계약', href: '/costs', order: 30, can: canSeeCost, tab: '월별 비용', icon: 'cost' },
  ],
}
