import type { Slot } from '@/core/slots'
import { SYSTEM_CTX } from '@/core/domain/auth/ctx'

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
      // 사람이 아니라 시스템이 돈다 — core 의 SYSTEM_CTX 하나로 전부 본다(05-questions X-4). 알림이 권한 때문에 비면 안 된다.
      run: async () => (await import('./service')).runDailyExpiry(SYSTEM_CTX),
    },
  ],
}
