import type { Slot } from '@/core/slots'
import { canReadAudit } from '@/core/domain/auth/policy'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽고, 실사 표시는 core/app/asset 을 거쳐 바꾼다.
export const slot: Slot = {
  id: 'inventory-audit',
  feature: 'inventory-audit',
  layer: 2,
  // 오늘 할 일 — 실사 미확인(screens.md "대시보드", 단계 U-7)
  // 오늘 할 일 "실사 미확인"(조치 필요 구역, 13-376 ②) — 0건도 보인다
  today: [{ zone: 'action', order: 40, can: canReadAudit, load: () => import('./pages/today-audit') }],
  navs: [
    // 자산 화면의 탭. 같은 asset 표의 점검 표시 축이다(rulebook 04-ui).
    { label: '실사', href: '/audit', order: 10.3, group: '/assets', can: canReadAudit },
  ],
  jobs: [
    {
      // 유예(1개월)가 지난 미확인 자산을 조사 대상으로 올린다(03-flows 9, 05-operations).
      name: 'audit-escalate',
      cron: '0 3 * * *',
      run: async () => (await import('./service')).runAuditEscalation(),
    },
    {
      // PC 관리 프로그램에 최근 접속한 기기를 확인한다 — 기기 수집(06:00) 다음(docs/flows/inventory-audit "자동 확인", 13-469 · 리뷰 R-435)
      name: 'audit-auto-check',
      cron: '15 6 * * *',
      run: async () => (await import('./service')).runAuditAutoCheck(),
    },
  ],
}
