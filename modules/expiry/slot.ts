import type { Slot } from '@/core/slots'

// 층 3 — 여러 원장을 모아 본다. lifecycle·account(층 1)과 cost(층 2)의 창구를 읽는다.
// 자기 테이블이 없다. 날마다 한 번 모아 알림을 남기는 것이 전부다.
export const slot: Slot = {
  id: 'expiry',
  layer: 3,
  jobs: [
    {
      name: 'expiry-daily',
      // 매일 09:00 — 05-operations 의 표
      cron: '0 9 * * *',
      run: async () => {
        const { runDailyExpiry, SYSTEM_CTX } = await import('./service')
        return runDailyExpiry(SYSTEM_CTX)
      },
    },
  ],
}
