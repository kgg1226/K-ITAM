import type { Slot } from '@/core/slots'
import { canJudgeLoss, canReportLost } from '@/core/domain/auth/policy'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽고, 사고 상태는 core/app/asset 을 거쳐 바꾼다.
export const slot: Slot = {
  id: 'loss',
  layer: 2,
  navs: [
    // 자산 화면의 탭. 같은 asset 표의 사고 상태 축이다(rulebook 04-ui).
    { label: '분실 처리', href: '/incidents', order: 10.2, group: '/assets', can: canJudgeLoss },
  ],
  assetActions: [
    {
      label: '분실 신고',
      href: (id) => `/incidents/report?asset=${id}`,
      order: 10,
      // 자기 자산(관리자는 아무 자산)이고, 판정 중이 아니고, 폐기되지 않았을 때만(03-flows 8).
      can: (ctx, a) => canReportLost(ctx, a) && a.incidentStatus === 'NONE' && a.opStatus !== 'DISPOSED',
    },
  ],
}
