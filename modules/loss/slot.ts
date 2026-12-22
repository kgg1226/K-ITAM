import type { Slot } from '@/core/slots'
import { canReadLoss, canReportLost } from '@/core/domain/auth/policy'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽고, 사고 상태는 core/app/asset 을 거쳐 바꾼다.
export const slot: Slot = {
  id: 'loss',
  feature: 'incident',
  layer: 2,
  // 오늘 할 일 — 판정 대기(screens.md "대시보드", 13-286 ②). 신고 목록을 볼 수 있는 사람에게만
  panels: [
    { place: 'dashboard.today', order: 10, can: canReadLoss, load: () => import('./pages/today-loss') },
  ],
  navs: [
    // 자산 화면의 탭. 같은 asset 표의 사고 상태 축이다(rulebook 04-ui).
    // 신고 화면은 목록을 못 보는 사람(자기 자산 신고)도 들어오므로 경로 끝을 화면 제목으로(R-215).
    {
      label: '보안 사고',
      href: '/incidents',
      order: 10.2,
      group: '/assets',
      can: canReadLoss,
      pages: [{ href: '/incidents/report', label: '보안 사고 신고' }],
    },
  ],
  assetActions: [
    {
      // 종류는 신고 화면에서 고른다(13-286 ①)
      label: '사고 신고',
      href: (id) => `/incidents/report?asset=${id}`,
      order: 10,
      // 자기 자산(관리자는 아무 자산)이고, 판정 중이 아니고, 폐기되지 않았을 때만(03-flows 8).
      can: (ctx, a) => canReportLost(ctx, a) && a.incidentStatus === 'NONE' && a.opStatus !== 'DISPOSED',
    },
  ],
}
