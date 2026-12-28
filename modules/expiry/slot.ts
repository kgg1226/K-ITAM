import type { Slot } from '@/core/slots'
import { SYSTEM_CTX } from '@/core/domain/auth/ctx'

// 층 3 — 여러 원장을 모아 본다. lifecycle·account(층 1)과 cost(층 2)의 창구를 읽는다.
// 자기 테이블이 없다. 날마다 한 번 모아 알림을 남기는 것이 전부다.
export const slot: Slot = {
  id: 'expiry',
  feature: 'renewal',
  layer: 3,
  // 오늘 할 일 — 30일 안에 만료(screens.md "대시보드", 단계 U-7). 계약은 비용 권한이 있을 때만 센다
  // 오늘 할 일 "30일 안에 만료"(조치 필요 구역, 13-376 ②) — 0건도 보인다
  today: [{ zone: 'action', order: 30, load: () => import('./pages/today-expiry') }],
  panels: [
    // 곧 만료 — 30일 안의 보증 · 계약 5건(단계 U-7b)
    { place: 'dashboard.soon', order: 10, load: () => import('./pages/soon-expiry') },
  ],
  jobs: [
    {
      name: 'expiry-daily',
      // 매일 09:00 — 05-operations 의 표
      cron: '0 9 * * *',
      // 사람이 아니라 시스템이 돈다 — core 의 SYSTEM_CTX 하나로 전부 본다(05-questions X-4). 알림이 권한 때문에 비면 안 된다.
      run: async () => (await import('./service')).runDailyExpiry(SYSTEM_CTX),
    },
  ],
}
