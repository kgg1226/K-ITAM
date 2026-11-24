import type { Slot } from '@/core/slots'
import { canManageAccount } from '@/core/domain/auth/policy'
import { fields } from './visibility'

// 층 1 — 원장을 들고 있다. classification·directory(층 0)만 참조한다.
// 소프트웨어 현황 화면은 좌석과 비용을 함께 보여주는 조합 화면이므로 cost(층 2)가 소유한다.
// 여기에는 계정 관리와 공용계정 화면만 둔다. navs 는 화면을 만들 때 켠다.
export const slot: Slot = {
  id: 'account',
  layer: 1,
  // 이 모듈이 가진 정보의 공개 범위(07-permissions, 단계 U-4)
  visibility: Object.values(fields),
  navs: [
    { label: '계정', href: '/accounts', order: 21, icon: 'account' },
    // 접근 가능자 명단은 담당자만 본다 — 07-permissions.
    // 같은 표(software_account)를 본다. 공용이냐 개인이냐는 그 안의 구분이다.
    { label: '공용 계정', href: '/accounts/shared', order: 21.1, can: canManageAccount, group: '/accounts' },
  ],
}
