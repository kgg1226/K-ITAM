import type { Slot } from '@/core/slots'
import { canReadAudit } from '@/core/domain/auth/policy'

// 층 2 — 자산 원장(lifecycle, 층 1)을 reads 로 읽고, 실사 표시는 core/app/asset 을 거쳐 바꾼다.
export const slot: Slot = {
  id: 'inventory-audit',
  layer: 2,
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
  ],
}
